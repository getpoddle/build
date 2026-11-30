import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const CATEGORIES = new Set([
  "general",
  "enterprise_sales",
  "partnerships",
  "technical_support",
  "billing_licensing",
  "security_compliance",
  "media_press",
  "other",
]);

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function validEmail(value: unknown): value is string {
  return typeof value === "string" && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function cleanString(value: unknown, maxLen: number): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLen);
}

// Naive per-IP sliding-window rate limiter (memory resets on isolate recycle).
const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000; // 1 hour
const RATE_LIMIT_MAX = 5;
const recentSubmissions = new Map<string, number[]>();

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const stamps = (recentSubmissions.get(ip) ?? []).filter(t => now - t < RATE_LIMIT_WINDOW_MS);
  if (stamps.length >= RATE_LIMIT_MAX) {
    recentSubmissions.set(ip, stamps);
    return true;
  }
  stamps.push(now);
  recentSubmissions.set(ip, stamps);
  return false;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    if (isRateLimited(ip)) {
      return new Response(
        JSON.stringify({ success: false, error: "Too many enquiries from this address. Please try again later." }),
        { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const body = await req.json();
    const { email, message, userId } = body;

    if (!validEmail(email)) {
      return new Response(
        JSON.stringify({ success: false, error: "Invalid email address" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
    if (typeof message !== "string" || message.trim().length < 10 || message.length > 5000) {
      return new Response(
        JSON.stringify({ success: false, error: "Message must be between 10 and 5000 characters" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const fullName = cleanString(body.full_name, 120);
    const companyName = cleanString(body.company_name, 200);
    const jobTitle = cleanString(body.job_title, 120);
    const subject = cleanString(body.subject, 200);
    const category = cleanString(body.category, 40);
    const privacyAcknowledged = body.privacy_acknowledged === true;
    const honeypot = cleanString(body.company_website, 200);

    if (!fullName) {
      return new Response(
        JSON.stringify({ success: false, error: "Full name is required" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
    if (!companyName) {
      return new Response(
        JSON.stringify({ success: false, error: "Company or organization is required" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
    if (!subject) {
      return new Response(
        JSON.stringify({ success: false, error: "Subject is required" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
    if (!category || !CATEGORIES.has(category)) {
      return new Response(
        JSON.stringify({ success: false, error: "A valid enquiry category is required" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
    if (!privacyAcknowledged) {
      return new Response(
        JSON.stringify({ success: false, error: "Privacy Policy acknowledgement is required" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const resendKey = Deno.env.get("RESEND_API_KEY");
    const adminEmail = Deno.env.get("ADMIN_EMAIL");

    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Spam honeypot: store the record but do not email anyone.
    const isSpam = honeypot !== null;

    // Insert and capture the generated id so status updates are IDOR-safe
    const { data: inserted } = await supabase
      .from("contact_messages")
      .insert({
        email,
        message,
        user_id: typeof userId === "string" && userId.length === 36 ? userId : null,
        status: "pending",
        full_name: fullName,
        company_name: companyName,
        job_title: jobTitle,
        subject,
        category,
      })
      .select("id")
      .single();

    const contactId: string | null = inserted?.id ?? null;

    if (!resendKey) {
      return new Response(
        JSON.stringify({ success: false, error: "Email service not configured" }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (isSpam) {
      if (contactId) {
        await supabase.from("contact_messages").update({ status: "failed" }).eq("id", contactId);
      }
      // Silently accept so bots do not learn they were caught
      return new Response(
        JSON.stringify({ success: true }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const safeEmail = escapeHtml(email);
    const safeFullName = escapeHtml(fullName);
    const safeCompanyName = escapeHtml(companyName);
    const safeJobTitle = escapeHtml(jobTitle ?? "—");
    const safeSubject = escapeHtml(subject ?? "(no subject)");
    const safeMessage = escapeHtml(message);
    const safeCategory = escapeHtml(category.replace(/_/g, " "));

    const teamHtml = `
      <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 24px;">
        <h2 style="color: #1e293b; margin-bottom: 4px;">New Contact Enquiry</h2>
        <p style="color: #64748b; font-size: 14px; margin-bottom: 24px;">via the Poddle Contact Us page</p>
        <table style="width: 100%; border-collapse: collapse;">
          <tr>
            <td style="padding: 12px 0; border-bottom: 1px solid #e2e8f0; font-weight: 600; color: #475569; width: 140px;">From</td>
            <td style="padding: 12px 0; border-bottom: 1px solid #e2e8f0; color: #1e293b;">${safeFullName} &lt;${safeEmail}&gt;</td>
          </tr>
          <tr>
            <td style="padding: 12px 0; border-bottom: 1px solid #e2e8f0; font-weight: 600; color: #475569;">Company</td>
            <td style="padding: 12px 0; border-bottom: 1px solid #e2e8f0; color: #1e293b;">${safeCompanyName} · ${safeJobTitle}</td>
          </tr>
          <tr>
            <td style="padding: 12px 0; border-bottom: 1px solid #e2e8f0; font-weight: 600; color: #475569;">Category</td>
            <td style="padding: 12px 0; border-bottom: 1px solid #e2e8f0; color: #1e293b;">${safeCategory}</td>
          </tr>
          <tr>
            <td style="padding: 12px 0; border-bottom: 1px solid #e2e8f0; font-weight: 600; color: #475569;">Subject</td>
            <td style="padding: 12px 0; border-bottom: 1px solid #e2e8f0; color: #1e293b;">${safeSubject}</td>
          </tr>
          <tr>
            <td style="padding: 12px 0; font-weight: 600; color: #475569; vertical-align: top;">Message</td>
            <td style="padding: 12px 0; color: #1e293b; white-space: pre-wrap;">${safeMessage}</td>
          </tr>
        </table>
        <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;" />
        <p style="color: #94a3b8; font-size: 12px;">Sent from Poddle · <a href="https://poddleme.com" style="color: #3b82f6;">poddleme.com</a></p>
      </div>
    `;

    const ackHtml = `
      <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 24px;">
        <h2 style="color: #1e293b; margin-bottom: 8px;">Thank you for contacting Poddle</h2>
        <p style="color: #475569; font-size: 14px; line-height: 1.6;">
          Hi ${safeFullName}, we have received your enquiry and our team will respond within
          1–2 business days.
        </p>
        <p style="color: #475569; font-size: 14px; line-height: 1.6;">
          Prefer to talk sooner? Book a free 30-minute demonstration directly with our team:
          <a href="https://calendly.com/olu-poddleme/30min" style="color: #2563eb;">calendly.com/olu-poddleme/30min</a>
        </p>
        <p style="color: #94a3b8; font-size: 12px; margin-top: 24px;">
          You are receiving this email because you submitted an enquiry at poddleme.com/contact.
        </p>
      </div>
    `;

    const emailResponses: Promise<Response>[] = [
      fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: "Poddle Contact <notifications@poddleme.com>",
          to: [adminEmail ?? "support@poddleme.com"],
          reply_to: email,
          subject: `Contact enquiry: ${subject ?? category}`,
          html: teamHtml,
        }),
      }),
      fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: "Poddle <notifications@poddleme.com>",
          to: [email],
          subject: "We've received your enquiry — Poddle",
          html: ackHtml,
        }),
      }),
    ];
    const results = await Promise.all(emailResponses);
    const teamOk = results[0].ok;
    const ackOk = results[1].ok;
    if (!teamOk) console.error("Resend team notify error:", await results[0].text());
    if (!ackOk) console.error("Resend acknowledgement error:", await results[1].text());

    if (contactId) {
      await supabase
        .from("contact_messages")
        .update({
          status: teamOk ? "new" : "failed",
          acknowledged_at: ackOk ? new Date().toISOString() : null,
        })
        .eq("id", contactId);
    }

    return new Response(
      JSON.stringify({ success: true }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    console.error("Contact email error:", err);
    return new Response(
      JSON.stringify({ success: false, error: "Internal server error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
