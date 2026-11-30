import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const ORG_SIZES = ["1-10", "11-50", "51-200", "201-1000", "1001-5000", "5000+"];
const TIMELINES = ["immediate", "1-month", "quarter", "exploring"];

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ success: false, error: "Method not allowed" }), {
      status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const body = await req.json();

    // ── Honeypot: hidden field must be empty; bots fill it ──
    if (typeof body.company_website === "string" && body.company_website.trim().length > 0) {
      // Pretend success so bots learn nothing.
      return new Response(JSON.stringify({ success: true }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const fullName = typeof body.full_name === "string" ? body.full_name.trim() : "";
    const workEmail = typeof body.work_email === "string" ? body.work_email.trim().toLowerCase() : "";
    const companyName = typeof body.company_name === "string" ? body.company_name.trim() : "";
    const jobTitle = typeof body.job_title === "string" ? body.job_title.trim() : "";
    const organizationSize = typeof body.organization_size === "string" ? body.organization_size : "";
    const country = typeof body.country === "string" ? body.country.trim() : "";
    const estimatedUsers = typeof body.estimated_users === "string" ? body.estimated_users.trim() : "";
    const primaryUseCase = typeof body.primary_use_case === "string" ? body.primary_use_case.trim() : "";
    const governanceRequirements = typeof body.governance_requirements === "string" ? body.governance_requirements.trim() : "";
    const implementationTimeline = typeof body.implementation_timeline === "string" ? body.implementation_timeline : "";
    const additionalInfo = typeof body.additional_info === "string" ? body.additional_info.trim() : "";
    const userId = typeof body.user_id === "string" && body.user_id.length > 0 ? body.user_id : null;

    // ── Validation ──
    if (!fullName || fullName.length > 120) {
      return new Response(JSON.stringify({ success: false, error: "Please provide your full name (max 120 characters)." }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (!workEmail || workEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(workEmail)) {
      return new Response(JSON.stringify({ success: false, error: "Please provide a valid work email address." }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (!companyName || companyName.length > 200) {
      return new Response(JSON.stringify({ success: false, error: "Please provide your company name (max 200 characters)." }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (jobTitle.length > 120) {
      return new Response(JSON.stringify({ success: false, error: "Job title must be 120 characters or fewer." }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (!ORG_SIZES.includes(organizationSize)) {
      return new Response(JSON.stringify({ success: false, error: "Please select your organization size." }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (!country || country.length > 100) {
      return new Response(JSON.stringify({ success: false, error: "Please provide your country (max 100 characters)." }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (!estimatedUsers || !/^\d{1,7}$/.test(estimatedUsers) || parseInt(estimatedUsers, 10) < 1) {
      return new Response(JSON.stringify({ success: false, error: "Please provide an estimated number of users (a whole number, 1 or more)." }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (!primaryUseCase || primaryUseCase.length > 2000) {
      return new Response(JSON.stringify({ success: false, error: "Please describe your primary use case (max 2000 characters)." }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (governanceRequirements.length > 2000) {
      return new Response(JSON.stringify({ success: false, error: "Governance/security requirements must be 2000 characters or fewer." }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (!TIMELINES.includes(implementationTimeline)) {
      return new Response(JSON.stringify({ success: false, error: "Please select an expected implementation timeline." }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (additionalInfo.length > 2000) {
      return new Response(JSON.stringify({ success: false, error: "Additional information must be 2000 characters or fewer." }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // ── Rate limiting: server-side, salted IP hash, sliding window ──
    const ipSalt = Deno.env.get("ENQUIRY_IP_SALT") ?? supabaseServiceKey.slice(0, 32);
    const forwardedFor = req.headers.get("x-forwarded-for") ?? "";
    const ip = forwardedFor.split(",")[0].trim() || "unknown";
    const ipHash = await sha256Hex(`${ipSalt}:${ip}`);

    const { data: allowed, error: rlError } = await supabase.rpc(
      "record_enterprise_enquiry_rate_limit",
      { p_ip_hash: ipHash, p_window_minutes: 60, p_max: 5 },
    );
    if (rlError) {
      console.error("Rate limit check failed:", rlError);
      return new Response(JSON.stringify({ success: false, error: "Could not verify request. Please try again." }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (allowed === false) {
      return new Response(JSON.stringify({ success: false, error: "Too many requests. Please try again later." }), {
        status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── Store (service role; table is unreachable via the Data API) ──
    const { error: insertError } = await supabase.from("enterprise_enquiries").insert({
      full_name: fullName,
      work_email: workEmail,
      company_name: companyName,
      job_title: jobTitle || null,
      organization_size: organizationSize,
      country,
      estimated_users: estimatedUsers,
      primary_use_case: primaryUseCase,
      governance_requirements: governanceRequirements || null,
      implementation_timeline: implementationTimeline,
      additional_info: additionalInfo || null,
      user_id: userId,
      ip_hash: ipHash,
      status: "new",
    });
    if (insertError) {
      console.error("Enquiry insert failed:", insertError);
      return new Response(JSON.stringify({ success: false, error: "Could not submit your enquiry. Please try again." }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── Notify sales ──
    const resendKey = Deno.env.get("RESEND_API_KEY");
    if (resendKey) {
      const summary = [
        ["Name", fullName],
        ["Work email", workEmail],
        ["Company", companyName],
        ["Job title", jobTitle || "—"],
        ["Organization size", organizationSize],
        ["Country", country],
        ["Estimated users", estimatedUsers],
        ["Primary use case", primaryUseCase],
        ["Governance/security requirements", governanceRequirements || "—"],
        ["Implementation timeline", implementationTimeline],
        ["Additional information", additionalInfo || "—"],
      ];
      const html = `
        <div style="font-family: sans-serif; max-width: 640px; margin: 0 auto; padding: 24px;">
          <h2 style="color:#1e293b;margin-bottom:4px;">New Enterprise Enquiry</h2>
          <p style="color:#64748b;font-size:14px;margin-bottom:24px;">via Poddle Enterprise Quote Request</p>
          <table style="width:100%;border-collapse:collapse;">
            ${summary.map(([label, value]) => `
              <tr>
                <td style="padding:10px 0;border-bottom:1px solid #e2e8f0;font-weight:600;color:#475569;width:220px;vertical-align:top;">${esc(label)}</td>
                <td style="padding:10px 0;border-bottom:1px solid #e2e8f0;color:#1e293b;white-space:pre-wrap;">${esc(value)}</td>
              </tr>`).join("")}
          </table>
          <p style="color:#94a3b8;font-size:12px;margin-top:24px;">Confidential — enterprise licensing. Sent from Poddle · <a href="https://poddleme.com" style="color:#3b82f6;">poddleme.com</a></p>
        </div>`;
      try {
        const emailRes = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            from: "Poddle Enterprise <onboarding@resend.dev>",
            to: [Deno.env.get("ADMIN_EMAIL") ?? "sales@poddleme.com"],
            reply_to: workEmail,
            subject: `Enterprise enquiry — ${companyName}`,
            html,
          }),
        });
        if (!emailRes.ok) console.error("Enquiry notification email failed:", await emailRes.text());
      } catch (e) {
        console.error("Enquiry notification email error:", e);
      }
    }

    return new Response(JSON.stringify({ success: true }), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("Enterprise enquiry error:", err);
    return new Response(JSON.stringify({ success: false, error: "Internal server error" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
