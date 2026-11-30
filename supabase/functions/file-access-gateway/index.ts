import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const SIGNED_URL_TTL_SECONDS = 5 * 60;

// Buckets the gateway may ever touch. Everything else is refused.
const ALLOWED_BUCKETS = new Set(["decision-evidence", "decision-outcome-evidence"]);

// Canonical path shapes: <workspace-uuid>/<user-uuid>/<uuid>.<ext>
const CANONICAL_PATH_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-z0-9]{2,10}$/;

interface GatewayRequest {
  operation: "download" | "preview";
  bucket: string;
  storage_path: string;
  workspace_id: string;
  file_record_id: string | null;
}

/**
 * Authoritative audit writer. Calls the backend-only log_file_access_backend
 * SECURITY DEFINER function through the service-role client. The actor is the
 * verified session user; org is derived server-side from the workspace.
 */
async function writeAudit(
  service: ReturnType<typeof createClient>,
  actorId: string,
  req: { workspace_id: string | null; bucket: string; operation: string },
  action: string,
  outcome: "allowed" | "denied",
  resourceId: string | null,
  details: Record<string, unknown>
): Promise<void> {
  try {
    const { error } = await service.rpc("log_file_access_backend", {
      p_actor_id: actorId,
      p_bucket: req.bucket,
      p_action: action,
      p_authorization_outcome: outcome,
      p_workspace_id: req.workspace_id,
      p_resource_id: resourceId,
      p_details: details,
    });
    if (error) console.error("[gateway] audit write failed", { action, outcome, code: error.code });
  } catch (e) {
    console.error("[gateway] audit write threw", { action, outcome, error: String(e) });
  }
}

function jsonError(status: number, message: string, headers = corsHeaders) {
  return new Response(JSON.stringify({ ok: false, error: message }), {
    status,
    headers: { ...headers, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return jsonError(401, "Authentication required");

    // Verify the caller's session with the anon client (never trust the body).
    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userError } = await userClient.auth.getUser();
    if (userError || !user) return jsonError(401, "Authentication required");

    let body: GatewayRequest;
    try {
      body = await req.json();
    } catch {
      return jsonError(400, "Invalid request body");
    }

    const { operation, bucket, storage_path, workspace_id, file_record_id } = body ?? ({} as GatewayRequest);

    if (operation !== "download" && operation !== "preview") {
      return jsonError(400, "Unsupported operation");
    }
    if (!ALLOWED_BUCKETS.has(bucket)) return jsonError(400, "Unknown bucket");
    if (
      typeof workspace_id !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(workspace_id)
    ) {
      return jsonError(400, "Invalid workspace id");
    }
    if (typeof storage_path !== "string" || !CANONICAL_PATH_RE.test(storage_path)) {
      return jsonError(400, "Invalid storage path");
    }
    // Path's workspace segment must equal the requested workspace.
    if (!storage_path.startsWith(`${workspace_id}/`)) {
      return jsonError(400, "Path does not belong to the requested workspace");
    }

    const service = createClient(supabaseUrl, serviceKey);

    // Workspace membership check (authoritative, server-side).
    const { data: membership } = await service
      .from("workspace_members")
      .select("workspace_id")
      .eq("workspace_id", workspace_id)
      .eq("user_id", user.id)
      .maybeSingle();
    if (!membership) {
      await writeAudit(service, user.id, { workspace_id, bucket, operation }, "access_denied", "denied", file_record_id ?? storage_path, { reason: "not_workspace_member" });
      return jsonError(403, "Not authorized for this workspace");
    }

    // Resource-level authorization: the file must be a registered record in
    // this workspace at exactly this path.
    let fileRecord: { original_name: string; mime_type: string } | null = null;
    if (bucket === "decision-evidence") {
      const { data } = await service
        .from("decision_evidence_files")
        .select("id, original_name, mime_type")
        .eq("workspace_id", workspace_id)
        .eq("storage_path", storage_path)
        .maybeSingle();
      if (!data) {
        await writeAudit(service, user.id, { workspace_id, bucket, operation }, "access_denied", "denied", file_record_id ?? storage_path, { reason: "unregistered_evidence_file" });
        return jsonError(403, "File is not registered in this workspace");
      }
      if (file_record_id && data.id !== file_record_id) {
        await writeAudit(service, user.id, { workspace_id, bucket, operation }, "access_denied", "denied", file_record_id, { reason: "record_id_mismatch", actual_id: data.id });
        return jsonError(403, "File record mismatch");
      }
      fileRecord = { original_name: data.original_name, mime_type: data.mime_type };
    } else {
      const { data } = await service
        .from("decision_outcome_evidence_files")
        .select("id, original_name, mime_type")
        .eq("workspace_id", workspace_id)
        .eq("storage_path", storage_path)
        .maybeSingle();
      if (!data) {
        await writeAudit(service, user.id, { workspace_id, bucket, operation }, "access_denied", "denied", file_record_id ?? storage_path, { reason: "unregistered_outcome_file" });
        return jsonError(403, "File is not registered in this workspace");
      }
      if (file_record_id && data.id !== file_record_id) {
        await writeAudit(service, user.id, { workspace_id, bucket, operation }, "access_denied", "denied", file_record_id, { reason: "record_id_mismatch", actual_id: data.id });
        return jsonError(403, "File record mismatch");
      }
      fileRecord = { original_name: data.original_name, mime_type: data.mime_type };
    }

    await writeAudit(service, user.id, { workspace_id, bucket, operation }, "download_authorized", "allowed", file_record_id ?? storage_path, {
      operation,
      storage_path,
    });

    if (operation === "preview") {
      // Signed URL issuance is recorded as such — never as a confirmed retrieval.
      const { data: signed, error: signError } = await service.storage
        .from(bucket)
        .createSignedUrl(storage_path, SIGNED_URL_TTL_SECONDS);
      if (signError || !signed) {
        await writeAudit(service, user.id, { workspace_id, bucket, operation }, "signed_url_issued", "denied", file_record_id ?? storage_path, { reason: "signing_failed" });
        return jsonError(502, "Unable to generate a secure link");
      }
      await writeAudit(service, user.id, { workspace_id, bucket, operation }, "signed_url_issued", "allowed", file_record_id ?? storage_path, { ttl_seconds: SIGNED_URL_TTL_SECONDS });
      return new Response(
        JSON.stringify({ ok: true, mode: "signed_url", signed_url: signed.signedUrl, original_name: fileRecord.original_name }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Download: server-side retrieval, then streaming to the caller. The
    // retrieval-observed record is written only after the object is fetched.
    const { data: blob, error: dlError } = await service.storage.from(bucket).download(storage_path);
    if (dlError || !blob) {
      await writeAudit(service, user.id, { workspace_id, bucket, operation }, "access_denied", "denied", file_record_id ?? storage_path, { reason: "storage_retrieval_failed" });
      return jsonError(502, "Unable to retrieve the file");
    }

    const bytes = new Uint8Array(await blob.arrayBuffer());
    await writeAudit(service, user.id, { workspace_id, bucket, operation }, "retrieval_observed", "allowed", file_record_id ?? storage_path, {
      size_bytes: bytes.byteLength,
      storage_path,
    });

    return new Response(bytes, {
      headers: {
        ...corsHeaders,
        "Content-Type": fileRecord.mime_type || "application/octet-stream",
        "Content-Disposition": `attachment; filename="${fileRecord.original_name.replace(/"/g, "")}"`,
      },
    });
  } catch (err) {
    console.error("[file-access-gateway] unexpected error", String(err));
    return jsonError(500, "Internal server error");
  }
});
