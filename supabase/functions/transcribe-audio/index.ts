import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

    const anonClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } }
    );

    const { data: { user }, error: authError } = await anonClient.auth.getUser();
    if (authError || !user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const openAiKey = Deno.env.get("OPENAI_API_KEY");
    if (!openAiKey) {
      return new Response(JSON.stringify({ error: "AI service not configured" }), {
        status: 503,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Parse multipart form data containing the audio file
    const contentLength = parseInt(req.headers.get('content-length') || '0', 10);
    const MAX_AUDIO_SIZE = 25 * 1024 * 1024;
    if (contentLength > MAX_AUDIO_SIZE) {
      return new Response(JSON.stringify({ error: 'Audio file too large. Maximum size is 25MB.' }), {
        status: 413,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const formData = await req.formData();
    const audioFile = formData.get("audio");
    if (!audioFile || typeof audioFile === "string") {
      return new Response(JSON.stringify({ error: "No audio file provided" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if ((audioFile as File).size > MAX_AUDIO_SIZE) {
      return new Response(JSON.stringify({ error: 'Audio file too large. Maximum size is 25MB.' }), {
        status: 413,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Optional workspace attribution for enterprise metering (voice input in
    // the War Room). Transcription is a billable provider operation: when the
    // workspace belongs to an organization, ledger it (no session allowance
    // unit — voice input is an input aid, not a session). If the ledger
    // cannot be verified, fail closed for this billable op with a retryable
    // message and record the failure for platform admins.
    const service = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );
    const wsIdAttr = formData.get("workspace_id");
    const wsAttributionId = typeof wsIdAttr === "string" && UUID_RE.test(wsIdAttr) ? wsIdAttr : null;
    const { data: wsOrgRow } = wsAttributionId
      ? await service.from("workspaces").select("organization_id").eq("id", wsAttributionId).maybeSingle()
      : { data: null };
    const wsOrganizationId = (wsOrgRow as { organization_id: string | null } | null)?.organization_id || null;
    if (wsOrganizationId) {
      const { data: capAllowed, error: capErr } = await service.rpc("enterprise_has_capability", {
        p_organization_id: wsOrganizationId,
        p_capability: "war_room",
      });
      if (capErr) {
        await service.rpc("enterprise_record_infrastructure_failure", {
          p_organization_id: wsOrganizationId,
          p_operation_type: "voice_transcription",
          p_detail: `capability check error: ${capErr.message}`,
        });
        return new Response(JSON.stringify({ error: "We could not verify your organization's AI allowance due to a temporary issue. Please try again in a few moments.", errorCode: "ENTITLEMENT_SERVICE_UNAVAILABLE", retryable: true }), {
          status: 503,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (capAllowed === false) {
        return new Response(JSON.stringify({ error: "War Room is not included in your organization's current licence. Contact Enterprise Sales to enable it.", errorCode: "CAPABILITY_NOT_LICENSED", capability: "war_room", contactEnterpriseSales: true }), {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    // Client sends browser locale (e.g. "en", "fr", "de") as a Whisper language hint
    const langHint = formData.get("language");
    const language = typeof langHint === "string" && langHint.trim().length >= 2
      ? langHint.trim().toLowerCase().slice(0, 8)
      : null;

    // Derive filename from the uploaded file's actual type so Whisper parses it correctly
    const mimeType = (audioFile as File).type || "audio/wav";
    const ext = mimeType.includes("ogg") ? "ogg" : mimeType.includes("webm") ? "webm" : mimeType.includes("mp4") ? "mp4" : "wav";
    const filename = `recording.${ext}`;

    // Forward to Whisper
    const whisperForm = new FormData();
    whisperForm.append("file", audioFile, filename);
    whisperForm.append("model", "whisper-1");
    whisperForm.append("response_format", "text");
    if (language) {
      whisperForm.append("language", language);
    }

    const whisperRes = await fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      headers: { "Authorization": `Bearer ${openAiKey}` },
      body: whisperForm,
    });

    if (!whisperRes.ok) {
      const err = await whisperRes.text();
      console.error("transcribe-audio: Whisper API error", err);
      if (wsOrganizationId) {
        await service.rpc("enterprise_record_ai_consumption_system", {
          p_organization_id: wsOrganizationId,
          p_workspace_id: wsAttributionId,
          p_user_id: user.id,
          p_operation_type: "voice_transcription",
          p_provider: "openai",
          p_model: "whisper-1",
          p_input_tokens: null,
          p_output_tokens: null,
          p_session_id: null,
          p_estimated_cost_usd: null,
          p_outcome: "failed_post_cost",
        });
      }
      return new Response(JSON.stringify({ error: "Transcription failed" }), {
        status: 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const rawTranscript = (await whisperRes.text()).trim();

    if (!rawTranscript) {
      return new Response(JSON.stringify({ text: "" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Clean up verbal fillers and restructure for strategic clarity
    const cleanRes = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${openAiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-5.6-sol",
        messages: [
          {
            role: "system",
            content: `You are a transcription editor. Your job is to clean up a voice recording transcript without changing the meaning.

Rules:
- Remove verbal fillers: "um", "uh", "er", "like", "you know", "kind of", "sort of", "basically", "literally", "I mean", "right", "okay so"
- Remove false starts and repeated phrases (e.g. "I think — I think we should" → "I think we should")
- Fix obvious speech-to-text errors based on context
- Keep the speaker's authentic voice, vocabulary, and intent
- Do NOT summarize, shorten, or reinterpret — preserve all their ideas and strategic variables
- Output only the cleaned transcript text with no commentary, labels, or preamble`,
          },
          {
            role: "user",
            content: rawTranscript,
          },
        ],
        max_completion_tokens: 1000,
      }),
    });

    const cleanData = await cleanRes.json();
    const cleanedText = cleanData.choices?.[0]?.message?.content?.trim() || rawTranscript;

    if (wsOrganizationId) {
      // Ledger the completed transcription (voice input does not consume a
      // session allowance unit). Whisper bills per audio minute; no reliable
      // token count exists, so cost is left null rather than guessed.
      await service.rpc("enterprise_record_ai_consumption_system", {
        p_organization_id: wsOrganizationId,
        p_workspace_id: wsAttributionId,
        p_user_id: user.id,
        p_operation_type: "voice_transcription",
        p_provider: "openai",
        p_model: cleanData.usage ? "gpt-5.6-sol" : "whisper-1+gpt-5.6-sol",
        p_input_tokens: cleanData.usage?.prompt_tokens ?? null,
        p_output_tokens: cleanData.usage?.completion_tokens ?? null,
        p_session_id: null,
        p_estimated_cost_usd: null,
        p_outcome: "finalized",
      });
    }

    return new Response(JSON.stringify({ text: cleanedText }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("transcribe-audio: unhandled error", String(err));
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
