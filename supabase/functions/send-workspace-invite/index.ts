import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } }
    );

    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json();
    const { workspace_id, organization_id, emails } = body;
    const p_role = typeof body.role === "string" && ["member", "admin"].includes(body.role) ? body.role : "member";
    const personalMessage = typeof body.message === "string" ? body.message.trim().slice(0, 500) : "";

    if (body.action === "revoke_customer_invitation") {
      const { data: allowed, error: checkError } = await supabase.rpc("is_admin");
      if (checkError || allowed !== true) return new Response(JSON.stringify({error:"Forbidden"}), {status:403,headers:{...corsHeaders,"Content-Type":"application/json"}});
      if (req.method !== "POST" || typeof body.invitation_id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.invitation_id)) return new Response(JSON.stringify({error:"Invalid request"}), {status:400,headers:{...corsHeaders,"Content-Type":"application/json"}});
      const {data,error} = await supabase.rpc("revoke_customer_invitation", {p_invitation_id:body.invitation_id});
      return new Response(JSON.stringify({success:!error && data === true}), {status:error || data !== true ? 409 : 200,headers:{...corsHeaders,"Content-Type":"application/json"}});
    }

    // Platform-admin invitation history, excluding secret tokens.
    if (body.action === "list_customer_invitations") {
      const { data: allowed, error: checkError } = await supabase.rpc("is_admin");
      if (checkError || allowed !== true) return new Response(JSON.stringify({ error: "Forbidden" }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const { data, error } = await createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!).from("organization_invites").select("id, organization_id, invited_email, role, created_at, expires_at, accepted_at, delivery_status").order("created_at", { ascending: false }).limit(200);
      return new Response(JSON.stringify(error ? { error: "Could not load invitations" } : { invitations: data }), { status: error ? 500 : 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (!Array.isArray(emails) || emails.length === 0) {
      return new Response(JSON.stringify({ error: "Missing required field: emails" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!workspace_id && !organization_id) {
      return new Response(JSON.stringify({ error: "Missing required field: workspace_id or organization_id" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Cap batch size to prevent abuse
    if (emails.length > 500) {
      return new Response(JSON.stringify({ error: "Cannot invite more than 500 people at once." }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Validate every email: must be a string, valid format, max 254 chars (RFC 5321)
    const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    const invalidEmails = emails.filter(
      (e: unknown) => typeof e !== "string" || e.length > 254 || !EMAIL_RE.test(e)
    );
    if (invalidEmails.length > 0) {
      return new Response(JSON.stringify({ error: `Invalid email address(es): ${invalidEmails.slice(0, 5).join(", ")}` }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const appUrl = Deno.env.get("APP_URL") || "https://poddleme.com";
    const resendKey = Deno.env.get("RESEND_API_KEY");

    const serviceSupabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    // ── Organization invite path ──────────────────────────────────────────
    if (organization_id) {
      const { data: orgRole } = await supabase.rpc("get_organization_role", {
        org_id: organization_id,
        uid: user.id,
      });

      const { data: platformAdmin, error: adminError } = await supabase.rpc("is_admin");
      const isPlatformAdmin = !adminError && platformAdmin === true;
      if (!isPlatformAdmin && (!orgRole || !["owner", "admin"].includes(orgRole))) {
        return new Response(JSON.stringify({ error: "Only organization owners and admins can invite members" }), {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Only owners can invite admins (admins invite members). The DB function
      // enforces the same rule — this is the user-facing message.
      if (!isPlatformAdmin && p_role === "admin" && orgRole !== "owner") {
        return new Response(JSON.stringify({ error: "Only organization owners can invite admins" }), {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Per-inviter send rate cap: at most 50 pending invites created in 24h.
      const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { count: recentCount } = await serviceSupabase
        .from("organization_invites")
        .select("id", { count: "exact", head: true })
        .eq("invited_by", user.id)
        .gte("created_at", since);
      if ((recentCount || 0) + emails.length > 50) {
        return new Response(JSON.stringify({ error: "Invitation limit reached. You can send up to 50 invitations per 24 hours." }), {
          status: 429,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const [{ data: organization }, { data: inviterProfile }] = await Promise.all([
        serviceSupabase.from("organizations").select("name").eq("id", organization_id).maybeSingle(),
        serviceSupabase.from("profiles").select("full_name, email").eq("id", user.id).maybeSingle(),
      ]);

      if (!organization) {
        return new Response(JSON.stringify({ error: "Organization not found" }), {
          status: 404,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const escapeHtml = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
      const inviterName = escapeHtml(isPlatformAdmin ? "Poddle AI" : inviterProfile?.full_name || inviterProfile?.email || "A team member");

      // PostgREST RPC builders are thenables, not native Promises.
      // An audit failure must never prevent an authorized email submission.
      async function logInviteEvent(event: Record<string, unknown>) {
        try {
          const { error } = await serviceSupabase.rpc("log_organization_invite_event", event);
          if (error) console.warn("organization_invite_audit_failed", error.code);
        } catch { console.warn("organization_invite_audit_failed"); }
      }

      console.info("organization_invite_send_requested", emails.length);
      const results: { email: string; success: boolean; error?: string; invitation_token?: string }[] = [];

      for (const email of emails) {
        let createdInviteId: string | null = null;
        let providerSubmitted = false;
        let invitationToken: string | undefined;
        try {
          // Handles owner/admin authorization, already-member, grace period,
          // atomic seat check, and single-live-invite (expires prior pending).
          // Invoked with the user's own token — it authorizes via auth.uid().
          const { data: inviteRows, error: inviteError } = await supabase
            .rpc("provision_org_member_invite", {
              p_organization_id: organization_id,
              p_email: email,
              p_role: p_role,
            });

          const rawRow = Array.isArray(inviteRows) ? inviteRows[0] : inviteRows;
          const inviteRow = rawRow?.ou_id && rawRow?.ou_token ? { id: rawRow.ou_id, token: rawRow.ou_token } : null;

          if (inviteError || !inviteRow) {
            const raw = typeof inviteError === "object" && inviteError !== null && "message" in inviteError
              ? String((inviteError as { message: unknown }).message)
              : "";
            const msg = raw.includes("already a member")
              ? "Recipient is already a member"
              : raw.includes("grace period")
              ? "Licence is in its grace period — new invitations are paused"
              : raw.includes("licensed capacity")
              ? "Organization seat limit reached"
              : raw.includes("Invalid role")
              ? "Invalid role"
              : "Failed to create invite";
            await logInviteEvent({
              p_organization_id: organization_id, p_invitation_id: null, p_action: "email_failed", p_details: { email, error: msg },
            });
            results.push({ email, success: false, error: msg });
            continue;
          }

          createdInviteId = inviteRow.id;
          // The caller already passed organization authorization. Only the platform
          // admin explicitly requesting a shareable link receives the token.
          invitationToken = isPlatformAdmin && body.return_link === true ? inviteRow.token : undefined;
          console.info("organization_invite_created", { providerConfigured: !!resendKey });
          await logInviteEvent({
            p_organization_id: organization_id, p_invitation_id: inviteRow.id, p_action: "created", p_details: { email, role: p_role },
          });

          const inviteUrl = `https://poddleme.com/#join-org/${inviteRow.token}`;

          if (!resendKey) {
            await serviceSupabase.from("organization_invites").update({
              delivery_status: "failed", last_delivery_error: "Email provider not configured",
              delivery_updated_at: new Date().toISOString(),
            }).eq("id", inviteRow.id);
            await logInviteEvent({
              p_organization_id: organization_id, p_invitation_id: inviteRow.id, p_action: "email_failed", p_details: { email, error: "provider_not_configured" },
            });
            results.push({ email, success: false, error: "Email delivery is not configured in Frankfurt", invitation_token: invitationToken });
            continue;
          }

          const emailBody = {
            from: "Poddle <hello@poddleme.com>",
            to: [email],
            subject: `You've been invited to join ${organization.name} on Poddle AI`,
            html: `
              <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 560px; margin: 0 auto; padding: 40px 24px; background: #f8fafc;">
                <div style="background: #fff; border-radius: 16px; padding: 40px; border: 1px solid rgba(15,23,42,0.08); box-shadow: 0 2px 8px rgba(15,23,42,0.04);">
                  <div style="width: 48px; height: 48px; background: linear-gradient(135deg,#1e3a5f,#0f2040); border-radius: 12px; display: flex; align-items: center; justify-content: center; margin-bottom: 24px;">
                    <span style="color: white; font-size: 20px; font-weight: 900;">P</span>
                  </div>
                  <h1 style="font-size: 22px; font-weight: 800; color: #0f172a; margin: 0 0 8px;">You've been invited to join ${escapeHtml(organization.name)} on Poddle AI</h1>
                  <p style="color: #64748b; font-size: 15px; line-height: 1.6; margin: 0 0 24px;">
                    <strong style="color: #0f172a;">${inviterName}</strong> has invited you to join
                    <strong style="color: #0f172a;">${escapeHtml(organization.name)}</strong> on Poddle — an AI-powered
                    decision governance platform where teams pressure-test decisions before they commit.
                  </p>
                  ${personalMessage ? `<div style="background: #f1f5f9; border-left: 3px solid #1e3a5f; padding: 12px 16px; margin: 0 0 24px; font-size: 14px; color: #334155; line-height: 1.6;">${personalMessage.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</div>` : ""}
                  <a href="${inviteUrl}" style="display: inline-block; background-color: #1e3a5f; color: #ffffff; text-decoration: none; padding: 16px 32px; border-radius: 10px; font-weight: 700; font-size: 15px; margin-bottom: 24px; border: 2px solid #1e3a5f; line-height: 1.2; letter-spacing: 0.2px;">
                    Accept invitation
                  </a>
                  <p style="color: #94a3b8; font-size: 12px; margin: 0 0 8px;">
                    This invitation is for <strong>${escapeHtml(email)}</strong> and expires on <strong>${new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })}</strong>.
                  </p>
                  <p style="color: #94a3b8; font-size: 12px; margin: 0;">
                    If you didn't expect this email, you can safely ignore it — no account will be created without your confirmation. Need help? Contact <a href="mailto:hello@poddleme.com" style="color: #1e3a5f;">hello@poddleme.com</a>.
                  </p>
                </div>
              </div>
            `,
          };

          providerSubmitted = true;
          const emailRes = await fetch("https://api.resend.com/emails", {
            signal: AbortSignal.timeout(15000),
            method: "POST",
            headers: {
              "Authorization": `Bearer ${resendKey}`,
              "Content-Type": "application/json",
              "Idempotency-Key": "organization-invite/" + inviteRow.id,
            },
            body: JSON.stringify(emailBody),
          });

          if (emailRes.ok) {
            const { data: saved, error: saveError } = await serviceSupabase.from("organization_invites").update({
              delivery_status: "sent", delivery_attempts: 1, last_delivery_error: null, delivery_updated_at: new Date().toISOString(),
            }).eq("id", inviteRow.id).eq("delivery_status", "pending").select("id").maybeSingle();
            if (saveError || !saved) {
              console.warn("organization_invite_provider_accepted_status_unconfirmed");
              results.push({ email, success: false, error: "Email provider accepted the request, but status could not be saved. Check invitation history before retrying.", invitation_token: invitationToken });
              continue;
            }
            await logInviteEvent({
              p_organization_id: organization_id, p_invitation_id: inviteRow.id, p_action: "email_sent", p_details: { email },
            });
            console.info("organization_invite_provider_accepted");
            results.push({ email, success: true, invitation_token: invitationToken });
          } else {
            await serviceSupabase.from("organization_invites").update({
              delivery_status: "failed", delivery_attempts: 1, last_delivery_error: `Email provider HTTP ${emailRes.status}`,
              delivery_updated_at: new Date().toISOString(),
            }).eq("id", inviteRow.id);
            await logInviteEvent({
              p_organization_id: organization_id, p_invitation_id: inviteRow.id, p_action: "email_failed", p_details: { email, status: emailRes.status },
            });
            console.warn("organization_invite_provider_rejected", emailRes.status);
            results.push({ email, success: false, error: "Email provider rejected the invitation (HTTP " + emailRes.status + "). Contact your administrator.", invitation_token: invitationToken });
          }
        } catch (e) {
          if (createdInviteId) {
            try {
              await serviceSupabase.from("organization_invites").update({
                delivery_status: "failed", delivery_attempts: providerSubmitted ? 1 : 0,
                last_delivery_error: providerSubmitted ? "Email delivery could not be confirmed" : "Email delivery was not attempted",
                delivery_updated_at: new Date().toISOString(),
              }).eq("id", createdInviteId).eq("delivery_status", "pending");
            } catch { console.warn("organization_invite_delivery_status_failed"); }
          }
          console.warn("organization_invite_send_failed", { created: !!createdInviteId, providerAttempted: providerSubmitted });
          results.push({ email, success: false, error: "Failed to send invite", invitation_token: invitationToken });
        }
      }

      return new Response(JSON.stringify({ results }), {
        headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    }

    // ── Workspace invite path (unchanged) ─────────────────────────────────

    if (emails.length > 50) {
      return new Response(JSON.stringify({ error: "Cannot invite more than 50 people at once." }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Verify caller is owner/admin
    const { data: membership } = await supabase
      .from("workspace_members")
      .select("role")
      .eq("workspace_id", workspace_id)
      .eq("user_id", user.id)
      .maybeSingle();

    if (!membership || !["owner", "admin"].includes(membership.role)) {
      return new Response(JSON.stringify({ error: "Only workspace owners and admins can invite members" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Fetch workspace name and inviter profile
    const [{ data: workspace }, { data: inviterProfile }] = await Promise.all([
      supabase.from("workspaces").select("name, seats").eq("id", workspace_id).maybeSingle(),
      supabase.from("profiles").select("full_name, email").eq("id", user.id).maybeSingle(),
    ]);

    if (!workspace) {
      return new Response(JSON.stringify({ error: "Workspace not found" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Pre-flight seat check (informational — the atomic DB function enforces the real limit)
    const { count: memberCount } = await supabase
      .from("workspace_members")
      .select("id", { count: "exact", head: true })
      .eq("workspace_id", workspace_id);

    const { count: pendingCount } = await supabase
      .from("workspace_invites")
      .select("id", { count: "exact", head: true })
      .eq("workspace_id", workspace_id)
      .is("accepted_at", null)
      .gt("expires_at", new Date().toISOString());

    const usedSeats = (memberCount || 0) + (pendingCount || 0);
    if (usedSeats + emails.length > workspace.seats) {
      return new Response(JSON.stringify({
        error: `Not enough seats. You have ${workspace.seats - usedSeats} seat(s) available.`,
      }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const results: { email: string; success: boolean; error?: string }[] = [];

    for (const email of emails) {
      try {
        // Check if already a member
        const { data: existingMember } = await serviceSupabase
          .from("workspace_members")
          .select("id")
          .eq("workspace_id", workspace_id)
          .eq("user_id", (
            await serviceSupabase.from("profiles").select("id").eq("email", email).maybeSingle()
          ).data?.id || "00000000-0000-0000-0000-000000000000")
          .maybeSingle();

        if (existingMember) {
          results.push({ email, success: false, error: "Already a member" });
          continue;
        }

        // Atomically check seat limit and insert the invite in a single
        // serialized DB transaction — prevents race conditions.
        const { data: inviteRow, error: inviteError } = await serviceSupabase
          .rpc("create_workspace_invite", {
            p_workspace_id: workspace_id,
            p_invited_email: email,
            p_invited_by: user.id,
          })
          .maybeSingle();

        if (inviteError || !inviteRow || inviteRow.error) {
          const msg = inviteRow?.error === "No seats available"
            ? "No seats available"
            : "Failed to create invite";
          results.push({ email, success: false, error: msg });
          continue;
        }

        const invite = { token: inviteRow.token };

        const inviteUrl = `${appUrl}/#join/${invite.token}`;
        const inviterName = inviterProfile?.full_name || inviterProfile?.email || "A team member";

        // Send email via Resend if configured
        if (resendKey) {
          const emailBody = {
            from: "Poddle <hello@poddleme.com>",
            to: [email],
            subject: `${inviterName} invited you to a private workspace on Poddle`,
            html: `
              <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 560px; margin: 0 auto; padding: 40px 24px; background: #f8fafc;">
                <div style="background: #fff; border-radius: 16px; padding: 40px; border: 1px solid rgba(15,23,42,0.08); box-shadow: 0 2px 8px rgba(15,23,42,0.04);">
                  <div style="width: 48px; height: 48px; background: linear-gradient(135deg,#1e3a5f,#0f2040); border-radius: 12px; display: flex; align-items: center; justify-content: center; margin-bottom: 24px;">
                    <span style="color: white; font-size: 20px; font-weight: 900;">P</span>
                  </div>
                  <h1 style="font-size: 22px; font-weight: 800; color: #0f172a; margin: 0 0 8px;">You're invited to a private workspace</h1>
                  <p style="color: #64748b; font-size: 15px; line-height: 1.6; margin: 0 0 24px;">
                    <strong style="color: #0f172a;">${inviterName}</strong> has invited you to join
                    <strong style="color: #0f172a;">${workspace.name}</strong> — a private, encrypted workspace on Poddle
                    where teams debate ideas with AI agents.
                  </p>
                  <a href="${inviteUrl}" style="display: inline-block; background-color: #1e3a5f; color: #ffffff; text-decoration: none; padding: 16px 32px; border-radius: 10px; font-weight: 700; font-size: 15px; margin-bottom: 24px; border: 2px solid #1e3a5f; line-height: 1.2; letter-spacing: 0.2px;">
                    Accept invitation
                  </a>
                  <p style="color: #94a3b8; font-size: 12px; margin: 0;">
                    This invite expires in 7 days. If you didn't expect this email, you can safely ignore it.
                  </p>
                </div>
              </div>
            `,
          };

          await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
              "Authorization": `Bearer ${resendKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify(emailBody),
          });
        }

        results.push({ email, success: true });
      } catch (e) {
        results.push({ email, success: false, error: "Failed to send invite" });
      }
    }

    return new Response(JSON.stringify({ results }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("send-workspace-invite error:", err);
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
