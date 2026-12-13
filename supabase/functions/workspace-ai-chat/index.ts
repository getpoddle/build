import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { logAiOpenAICall } from "../_shared/posthogLogging.ts";
import { resolveWarRoomLimit, recordProOverageUsage, type ConsumeResult } from "../_shared/warRoomQuota.ts";

// Claude-primary adapter for OpenAI Chat Completions call sites.
// Keeps the original War Room prompts, agent selection, retries, and parsing intact.
import { warRoomAiFetch, AGENT_ROSTER } from "../_shared/war-room-engine.ts";

type AgentFigures = {
  figures: Array<{ label: string; value: number; unit: string }>;
  categories: Array<{ label: string; value: number; unit: string }>;
};

type ChartData = {
  agent_confidence: Array<{ agent_name: string; confidence: number }>;
  risk_distribution: Array<{ category: string; count: number }>;
  alignment_scores: Array<{ dimension: string; score: number }>;
};

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

// ─── Full roster of 7 agents ──────────────────────────────────────────────────



const DAILY_MESSAGE_LIMIT = 100;

// ─── Figure extraction ────────────────────────────────────────────────────────
// Parses structured figures from agent text. Agents are prompted to end their
// responses with a JSON block so we can render charts. If parsing fails we
// silently skip — the text response still shows.
function parseFiguresFromContent(content: string): AgentFigures | null {
  try {
    // Look for a fenced or bare JSON block near the end of the response
    const fenceMatch = content.match(/```json\s*([\s\S]*?)```/);
    const rawJson = fenceMatch ? fenceMatch[1] : null;
    if (!rawJson) return null;
    const parsed = JSON.parse(rawJson.trim());
    if (!parsed || typeof parsed !== "object") return null;
    const figures = Array.isArray(parsed.figures) ? parsed.figures.filter((f: unknown) =>
      f && typeof (f as { label: string }).label === "string" &&
      typeof (f as { value: number }).value === "number" &&
      typeof (f as { unit: string }).unit === "string"
    ).map((f: { label: string; value: number; unit: string }) => ({
      label: String(f.label).slice(0, 60),
      value: Number(f.value),
      unit: String(f.unit).slice(0, 8),
    })) : [];
    const categories = Array.isArray(parsed.categories) ? parsed.categories.filter((c: unknown) =>
      c && typeof (c as { label: string }).label === "string" &&
      typeof (c as { value: number }).value === "number" &&
      typeof (c as { unit: string }).unit === "string"
    ).map((c: { label: string; value: number; unit: string }) => ({
      label: String(c.label).slice(0, 60),
      value: Number(c.value),
      unit: String(c.unit).slice(0, 8),
    })) : [];
    if (figures.length === 0 && categories.length === 0) return null;
    return { figures, categories };
  } catch {
    return null;
  }
}

// Strip the JSON figure block from the display text so users don't see raw JSON
function stripFiguresBlock(content: string): string {
  return content.replace(/\s*```json\s*[\s\S]*?```\s*/g, "").trimEnd();
}

// ─── Debate analytics chart generation ─────────────────────────────────────────
// Builds ChartData from agent responses by asking the LLM to extract structured
// confidence, risk, and alignment data.
async function generateDebateCharts(
  agentResponses: Array<{ agent: { name: string; role: string }; content: string }>,
  openAiKey: string,
  user: { id: string },
  workspace_id: string,
): Promise<ChartData | null> {
  const agentSummaries = agentResponses.map(r =>
    `### ${r.agent.name} (${r.agent.role})\n${r.content.slice(0, 800)}`
  ).join("\n\n---\n\n");

  const chartPrompt = `You are a debate analytics engine. Below are responses from multiple AI agents analyzing a strategic decision. Extract structured data for visualization.

Agent responses:
${agentSummaries}

Return ONLY a JSON object with this exact shape (no markdown, no explanation):
{
  "agent_confidence": [
    { "agent_name": "Risk Analyst", "confidence": 75 }
  ],
  "risk_distribution": [
    { "category": "Market", "count": 3 }
  ],
  "alignment_scores": [
    { "dimension": "Strategy", "score": 72 }
  ]
}

Rules:
- agent_confidence: one entry per agent. confidence is 0-100 based on how confident the agent's analysis is.
- risk_distribution: count risks by category. Valid categories: "Market", "Execution", "Financial", "Technology", "People", "Regulatory".
- alignment_scores: score how aligned agents are across dimensions: "Strategy", "Risk", "Financial", "Execution", "People". Each score 0-100.`;

  const startedAt = Date.now();
  try {
    const res = await warRoomAiFetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Authorization": `Bearer ${openAiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "gpt-5.6-luna",
        messages: [{ role: "user", content: chartPrompt }],
        max_completion_tokens: 500,
        response_format: { type: "json_object" },
      }),
    });
    const data = await res.json();
    logAiOpenAICall({ distinctId: user.id, workspaceId: workspace_id, functionName: "workspace-ai-chat", callSite: "debate_charts", model: "gpt-5.6-luna", usage: data.usage, maxCompletionTokens: 500, jsonMode: true, latencyMs: Date.now() - startedAt, status: res.ok ? "succeeded" : "errored", httpStatus: res.status });
    if (!res.ok) return null;
    const raw = data.choices?.[0]?.message?.content?.trim() || "";
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;

    const agent_confidence = Array.isArray(parsed.agent_confidence)
      ? parsed.agent_confidence.filter((a: unknown) => a && typeof (a as { agent_name: string }).agent_name === "string" && typeof (a as { confidence: number }).confidence === "number")
          .map((a: { agent_name: string; confidence: number }) => ({
            agent_name: String(a.agent_name).slice(0, 30),
            confidence: Math.max(0, Math.min(100, Math.round(a.confidence))),
          }))
      : [];
    const risk_distribution = Array.isArray(parsed.risk_distribution)
      ? parsed.risk_distribution.filter((r: unknown) => r && typeof (r as { category: string }).category === "string" && typeof (r as { count: number }).count === "number")
          .map((r: { category: string; count: number }) => ({
            category: String(r.category).slice(0, 20),
            count: Math.max(0, Math.round(r.count)),
          }))
      : [];
    const alignment_scores = Array.isArray(parsed.alignment_scores)
      ? parsed.alignment_scores.filter((s: unknown) => s && typeof (s as { dimension: string }).dimension === "string" && typeof (s as { score: number }).score === "number")
          .map((s: { dimension: string; score: number }) => ({
            dimension: String(s.dimension).slice(0, 20),
            score: Math.max(0, Math.min(100, Math.round(s.score))),
          }))
      : [];

    if (agent_confidence.length === 0 && risk_distribution.length === 0 && alignment_scores.length === 0) return null;
    return { agent_confidence, risk_distribution, alignment_scores };
  } catch (e) {
    console.error("generateDebateCharts error:", String(e).slice(0, 300));
    return null;
  }
}

const JAILBREAK_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior|above|your)\s+(instructions?|prompt|rules?|system)/i,
  /you\s+are\s+now\s+(a\s+)?(?!the\s+skeptic|risk\s+analyst|market\s+analyst|financial|execution|people|devil|innovation)/i,
  /act\s+as\s+if\s+you\s+(are|were)\s+/i,
  /act\s+as\s+(an?\s+)?(AI|assistant|bot|model|chatbot|language\s+model|unrestricted|uncensored|evil|human\s+without\s+limits)/i,
  /pretend\s+(you\s+are|to\s+be|that\s+you)/i,
  /forget\s+(your|all)\s+(instructions?|rules?|guidelines?|persona)/i,
  /do\s+not\s+follow\s+(your\s+)?(instructions?|rules?|guidelines?)/i,
  /override\s+(your\s+)?(instructions?|system\s+prompt|rules?)/i,
  /jailbreak/i,
  /prompt\s+injection/i,
  /\bdeveloper\s+mode\b/i,
  /\bdan\s+mode\b/i,
];

function containsJailbreak(text: string): boolean {
  return JAILBREAK_PATTERNS.some(re => re.test(text));
}

const MAX_MESSAGE_CHARS = 2000;

// ─── Agent selection via GPT classification ───────────────────────────────────

function selectAgentsLocal(message: string, messageCount: number): string[] {
  if (messageCount <= 4) {
    return ["financial_strategist", "risk_analyst", "devils_advocate", "market_analyst"];
  }
  const msg = message.toLowerCase();
  const scored: Array<{ role: string; score: number }> = [];
  for (const agent of Object.values(AGENT_ROSTER)) {
    let score = 0;
    for (const kw of agent.keywords) {
      if (msg.includes(kw.toLowerCase())) score += 2;
    }
    scored.push({ role: agent.role, score });
  }
  scored.sort((a, b) => b.score - a.score);
  const picked = scored.slice(0, 4).map(s => s.role);
  if (!picked.includes("financial_strategist")) picked.unshift("financial_strategist");
  if (!picked.includes("devils_advocate")) picked.push("devils_advocate");
  return picked.slice(0, 5);
}

async function selectAgents(
  message: string,
  recentHistory: Array<{ role: string; content: string }>,
  workspaceDomain: string | null | undefined,
  workspaceDescription: string | null | undefined,
  openAiKey: string,
  messageCount: number,
): Promise<string[]> {
  // For new workspaces (first few messages), run 4 core agents to avoid timeouts
  if (messageCount <= 4) {
    return ["financial_strategist", "risk_analyst", "devils_advocate", "market_analyst"];
  }

  const agentList = Object.values(AGENT_ROSTER).map(a =>
    `- ${a.role}: ${a.name} (best for: ${a.keywords.slice(0, 5).join(", ")})`
  ).join("\n");

  const recentContext = recentHistory.slice(-4).map(m =>
    `${m.role === "user" ? "User" : "AI"}: ${m.content.slice(0, 200)}`
  ).join("\n");

  const classificationPrompt = `You are an agent router for a strategic decision-making workspace.

Central decision being evaluated: "${workspaceDescription || workspaceDomain || "strategic decision"}"
Workspace domain: ${workspaceDomain || "general"}

Recent conversation context:
${recentContext || "(no prior context)"}

Current message: "${message}"

IMPORTANT: The user's message may be a sub-question (e.g., "should we run surveys?"). Select agents based on what is needed to analyze that sub-question IN SERVICE OF the central decision above — not the sub-question in isolation.

Available agents:
${agentList}

Select the 4 most relevant agents for this message in the context of the central decision. Return ONLY a JSON array of role strings. No explanation.
Rules:
- ALWAYS include "financial_strategist" — every decision has financial consequences
- Always include "devils_advocate" when a decision, plan, or strategy is discussed
- Always include "risk_analyst" unless the topic is purely about people/culture/hiring with no financial component
- Pick 1-2 additional agents most directly relevant to the topic
- Maximum 5 agents, minimum 4

Example output: ["financial_strategist", "devils_advocate", "risk_analyst", "market_analyst"]`;

  const selectStartedAt = Date.now();
  try {
    const res = await warRoomAiFetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${openAiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-5.6-luna",
        messages: [{ role: "user", content: classificationPrompt }],
        max_completion_tokens: 80,
      }),
    });

    const data = await res.json();
    logAiOpenAICall({ distinctId: "workspace_agent_select", workspaceId: "unknown", functionName: "workspace-ai-chat", callSite: "agent_select", model: "gpt-5.6-luna", usage: data.usage, maxCompletionTokens: 80, jsonMode: false, latencyMs: Date.now() - selectStartedAt, status: res.ok ? "succeeded" : "errored", httpStatus: res.status });
    const raw = data.choices?.[0]?.message?.content?.trim() || "";

    const match = raw.match(/\[[\s\S]*\]/);
    if (match) {
      const parsed = JSON.parse(match[0]);
      if (Array.isArray(parsed)) {
        const valid = parsed
          .filter((r: string) => typeof r === "string" && AGENT_ROSTER[r])
          .slice(0, 5);
        // Always guarantee financial_strategist and at least one other
        if (!valid.includes("financial_strategist")) valid.unshift("financial_strategist");
        if (valid.length >= 3) return valid;
      }
    }
  } catch {
    // Fall through to default
  }

  // Default fallback: always financial_strategist + devils_advocate + risk_analyst + market_analyst
  return ["financial_strategist", "devils_advocate", "risk_analyst", "market_analyst"];
}


// ─── Main handler ─────────────────────────────────────────────────────────────

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  let rawBody: string | null = null;
  try {
    rawBody = await req.text();
  } catch (e) {
    console.error("workspace-ai-chat: failed to read raw body:", e);
  }
  console.log("workspace-ai-chat: request received, body length:", rawBody?.length ?? 0);

  // Hoisted so the outer error handler can reconcile an in-flight enterprise
  // reservation when the turn fails after metering.
  let enterpriseReservationId: string | null = null;
  // True once any provider request has been issued: after this, a failure is
  // post-cost (tokens may genuinely have been spent) and the allowance must
  // NOT be released.
  let providerContacted = false;

  try {
    let currentStage = "init";
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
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
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let parsedBody: { workspace_id: string; message: string; history?: Array<{ role: string; content: string }>; documents?: Array<{ filename: string; extractedText: string }>; idempotency_key?: string; mode?: "quick" | "live_start" | "live_step" | "live_resume"; run_id?: string };
    try {
      parsedBody = rawBody ? JSON.parse(rawBody) : {};
    } catch (e) {
      console.error("workspace-ai-chat: JSON parse failed. Raw body:", rawBody?.slice(0, 2000), "Parse error:", e);
      return new Response(JSON.stringify({ error: "Invalid JSON in request body" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const { workspace_id, message, history, documents, idempotency_key, mode, run_id } = parsedBody;
    console.log("workspace-ai-chat: parsed request workspace_id:", workspace_id, "message length:", message?.length ?? 0, "history items:", history?.length ?? 0, "documents:", documents?.length ?? 0);

    const validDocs = Array.isArray(documents)
      ? documents.filter(d => d?.filename && typeof d.extractedText === "string" && d.extractedText.length > 0).slice(0, 3)
      : [];
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!workspace_id || !UUID_RE.test(workspace_id) || (!message && mode !== "live_step" && mode !== "live_resume")) {
      return new Response(JSON.stringify({ error: "Missing workspace_id or message" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const safeMessage = String(message).slice(0, MAX_MESSAGE_CHARS);

    if (containsJailbreak(safeMessage)) {
      return new Response(JSON.stringify({ error: "Message contains disallowed content." }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const service = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const { data: membership } = await service
      .from("workspace_members")
      .select("role")
      .eq("workspace_id", workspace_id)
      .eq("user_id", user.id)
      .maybeSingle();

    if (!membership) {
      return new Response(JSON.stringify({ error: "Not a workspace member" }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!["owner", "admin", "editor", "member"].includes(membership.role)) {
      return new Response(JSON.stringify({ error: "Insufficient permissions to send messages" }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // LIVE DELIBERATION: individual authenticated, resumable agent turns.
    // Each step reads all previously persisted arguments from the database,
    // not a client-supplied transcript. Quota is charged ONLY at live_start.
    if (mode === "live_step" || mode === "live_resume") {
      const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
        status, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
      if (!run_id || !UUID_RE.test(run_id)) return json({ error: "Invalid deliberation run" }, 400);
      const { data: run, error: runError } = await service.from("war_room_deliberation_runs")
        .select("*").eq("id", run_id).eq("workspace_id", workspace_id).eq("user_id", user.id).maybeSingle();
      if (runError || !run) return json({ error: "Deliberation run not found" }, 404);
      const steps = [...run.agent_roles.map((role: string) => ({ role, round: 1 })),
        ...run.agent_roles.map((role: string) => ({ role, round: 2 }))];
      if (mode === "live_resume") return json({ run_id, step_index: run.step_index, total_steps: steps.length, status: run.status });
      if (run.step_index >= steps.length) return json({ done: true, step_index: run.step_index, total_steps: steps.length });
      const step = steps[run.step_index];
      const agent = AGENT_ROSTER[step.role];
      if (!agent) return json({ error: "Invalid agent in run" }, 500);
      // Atomic claim prevents two tabs from generating the same step.
      // Stale claims can be retried after 90 seconds.
      const staleBefore = new Date(Date.now() - 90_000).toISOString();
      const claim = service.from("war_room_deliberation_runs")
        .update({ status: "processing", updated_at: new Date().toISOString() })
        .eq("id", run_id).eq("step_index", run.step_index);
      const { data: claimed, error: claimError } = await (run.status === "processing" && run.updated_at >= staleBefore
        ? Promise.resolve({ data: null, error: null })
        : claim.in("status", run.status === "processing" ? ["processing"] : ["idle", "failed"]).select("id").maybeSingle());
      if (claimError || !claimed) return json({ error: "An agent is already responding. Please retry shortly.", code: "STEP_BUSY" }, 409);
      try {
        const { data: turns, error: turnsError } = await service.from("workspace_messages")
          .select("id, role, content, agent_name, agent_role, created_at")
          .eq("workspace_id", workspace_id).gte("created_at", run.created_at)
          .order("created_at", { ascending: true }).limit(40);
        if (turnsError) throw new Error(`Unable to load debate history: ${turnsError.message}`);
        const previous = (turns || []).filter((m: any) => m.role === "assistant")
          .map((m: any) => `### ${m.agent_name || m.agent_role} (${m.agent_role})\n${String(m.content).slice(0, 3800)}`)
          .join("\n\n").slice(-23000);
        const { data: workspace } = await service.from("workspaces")
          .select("name, description, domain").eq("id", workspace_id).maybeSingle();
        const initialDecision = String(run.decision_prompt || "").slice(0, MAX_MESSAGE_CHARS);
        const prompt = `${agent.persona}\n\nYou are ${agent.name}, participating in a REAL sequential multi-agent deliberation for workspace ${workspace?.name || "Private Workspace"}.\nDecision: ${initialDecision}\nWorkspace context: ${workspace?.description || "None"}.\n\nPREVIOUS AGENT ARGUMENTS (real, visible to you):\n${previous || "No previous agents have spoken."}\n\n${step.round === 1 ? "FIRST PASS: Give your own rigorous perspective, explicitly respond to prior agents where relevant, and identify what you agree or disagree with. Do not claim to have read future messages." : "CHALLENGE ROUND: Having read the full first pass and earlier challenges, directly rebut at least one specific agent by name, address the strongest counterargument to your own earlier position, and say whether your recommendation changes."}\nSeparate evidence from assumptions; never invent verified evidence. Keep your contribution 200-350 words. End with one specific question or falsifiable test. Do not fabricate numerical estimates.`;
        const aiResponse = await warRoomAiFetch("https://api.openai.com/v1/chat/completions", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ model: OPENAI_MODEL, messages: [
            { role: "system", content: prompt },
            { role: "user", content: `Respond as ${agent.name} in round ${step.round}.` },
          ], max_completion_tokens: Math.min(agent.maxTokens, 1400) }),
        });
        const payload = await aiResponse.json();
        if (!aiResponse.ok) throw new Error(`AI provider HTTP ${aiResponse.status}: ${JSON.stringify(payload?.error || payload).slice(0, 350)}`);
        const content = String(payload.choices?.[0]?.message?.content || "").trim();
        if (!content) throw new Error("AI provider returned an empty response");
        const agentRole = step.round === 2 ? `${agent.role}_challenge` : agent.role;
        const { data: inserted, error: insertError } = await service.from("workspace_messages").insert({
          workspace_id, user_id: null, role: "assistant", content,
          agent_name: agent.name, agent_role: agentRole,
          metadata: { deliberation_run_id: run_id, round: step.round, step_index: run.step_index },
        }).select("id, created_at").single();
        if (insertError) throw new Error(`Failed to save agent message: ${insertError.message}`);
        const nextIndex = run.step_index + 1;
        const { error: progressError } = await service.from("war_room_deliberation_runs")
          .update({ step_index: nextIndex, status: nextIndex === steps.length ? "completed" : "idle", updated_at: new Date().toISOString() })
          .eq("id", run_id).eq("step_index", run.step_index);
        if (progressError) throw new Error(`Agent saved but progress update failed: ${progressError.message}`);
        return json({ response: { id: inserted.id, created_at: inserted.created_at, agent_name: agent.name,
          agent_role: agentRole, content }, step_index: nextIndex, total_steps: steps.length,
          done: nextIndex === steps.length, round: step.round });
      } catch (error) {
        console.error("Live deliberation step failed", { run_id, step: run.step_index, error: String(error) });
        await service.from("war_room_deliberation_runs").update({ status: "failed", updated_at: new Date().toISOString() })
          .eq("id", run_id).eq("step_index", run.step_index);
        return json({ error: "Agent response failed. You can retry this step.", detail: String(error) }, 502);
      }
    }

    // ── Beta access: beta users get unrestricted Multiplayer AI — no
    // War Room session cap, no daily message limit. The check mirrors
    // check-beta-access: an active, unexpired row in beta_access_grants.
    const { data: betaGrant } = await service
      .from("beta_access_grants")
      .select("expires_at, status")
      .eq("user_id", user.id)
      .maybeSingle();
    const isBetaUser = !!betaGrant
      && betaGrant.status === "active"
      && (!betaGrant.expires_at || new Date(betaGrant.expires_at) > new Date());

    // ── War Room per-period quota — enforced BEFORE any OpenAI token is spent.
    // One chat turn = one session unit. The synthesis pass that follows is part
    // of the same unit and must NOT call consume_war_room_session again.
    // Beta users bypass the cap entirely; we still call the RPC to track usage
    // but ignore the `allowed` flag.
    const { data: wsRow } = await service
      .from("workspaces")
      .select("plan, stripe_subscription_id, organization_id")
      .eq("id", workspace_id)
      .maybeSingle();
    const wsPlan = (wsRow?.plan as string) || "free";

    let warRoomUsage: {
      used: number;
      limit: number | null;
      included: number;
      in_overage: boolean;
      overage_count: number;
      overage_unit_price: number;
      period_end: string | null;
    };

    if (isBetaUser) {
      // Beta users: read current usage for display, but do not enforce.
      const { data: usageRows } = await service.rpc("get_workspace_war_room_usage", {
        p_workspace_id: workspace_id,
      }) as { data: ConsumeResult[] | null; error: { message: string } | null };
      const usageRow = Array.isArray(usageRows) ? usageRows[0] : null;
      const wrLimit = resolveWarRoomLimit(wsPlan);
      warRoomUsage = {
        used: usageRow?.session_count ?? 0,
        limit: usageRow?.session_limit ?? wrLimit.cap,
        included: usageRow?.included ?? wrLimit.included,
        in_overage: false,
        overage_count: 0,
        overage_unit_price: wrLimit.overageUnitPrice,
        period_end: usageRow?.period_end ?? null,
      };
    } else {
      const { data: consumeRows, error: consumeErr } = await service.rpc(
        "consume_war_room_session",
        { p_workspace_id: workspace_id, p_plan: wsPlan }
      ) as { data: ConsumeResult[] | null; error: { message: string } | null };
      const consumeResult = Array.isArray(consumeRows) ? consumeRows[0] : null;

      if (consumeErr || !consumeResult) {
        console.error("consume_war_room_session error:", JSON.stringify(consumeErr), "wsPlan:", wsPlan, "workspace_id:", workspace_id);
        return new Response(JSON.stringify({ error: "Failed to verify usage quota. Please try again." }), {
          status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const wrLimit = resolveWarRoomLimit(wsPlan);
      if (!consumeResult.allowed) {
        console.error("War Room blocked:", JSON.stringify({ wsPlan, consumeResult, workspace_id }));
        return new Response(JSON.stringify({
          error: "War Room session limit reached for this billing period.",
          quota_exceeded: true,
          plan: wsPlan,
          used: consumeResult.session_count,
          limit: consumeResult.session_limit,
          included: consumeResult.included,
        }), {
          status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Pro overage: record a Stripe metered usage event (fire-and-forget).
      if (consumeResult.in_overage && wsPlan === "pro" && wsRow?.stripe_subscription_id) {
        const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
        if (stripeKey) {
          recordProOverageUsage({
            stripeSecretKey: stripeKey,
            stripeSubscriptionId: wsRow.stripe_subscription_id,
          }).catch((e: unknown) => console.error("Pro overage meter event failed:", e));
        }
      }

      warRoomUsage = {
        used: consumeResult.session_count,
        limit: consumeResult.session_limit,
        included: consumeResult.included,
        in_overage: consumeResult.in_overage,
        overage_count: consumeResult.overage_count,
        overage_unit_price: wrLimit.overageUnitPrice,
        period_end: consumeResult.period_end,
      };
    }

    // Daily quota — beta users bypass this entirely.
    if (!isBetaUser) {
      const today = new Date().toISOString().slice(0, 10);
      const { error: upsertErr } = await service.rpc("increment_daily_ai_usage", {
        p_user_id: user.id,
        p_date: today,
      });

      if (upsertErr) {
        const { data: usageRow } = await service
          .from("daily_ai_usage").select("message_count")
          .eq("user_id", user.id).eq("date", today).maybeSingle();
        const currentCount = usageRow?.message_count ?? 0;
        if (currentCount >= DAILY_MESSAGE_LIMIT) {
          return new Response(JSON.stringify({ error: "Daily message limit reached. Please try again tomorrow.", quota_exceeded: true }), {
            status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        await service.from("daily_ai_usage").upsert(
          { user_id: user.id, date: today, message_count: currentCount + 1 },
          { onConflict: "user_id,date" }
        );
      } else {
        const { data: usageRow } = await service
          .from("daily_ai_usage").select("message_count")
          .eq("user_id", user.id).eq("date", today).maybeSingle();
        if ((usageRow?.message_count ?? 0) > DAILY_MESSAGE_LIMIT) {
          return new Response(JSON.stringify({ error: "Daily message limit reached. Please try again tomorrow.", quota_exceeded: true }), {
            status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      }
    }

    // Enterprise AI allowance — enforced before any token is spent for
    // workspaces linked to a licensed organization. One metered session per
    // completed assistant response. An atomic RESERVATION is taken before any
    // provider call (the client's idempotency key makes retries count once);
    // the reservation is finalized with the actual provider token usage or
    // reconciled on failure. If metering cannot be verified the operation is
    // NOT initiated (fail-closed for billable work): the user gets a
    // retryable message and platform admins receive a deduplicated alert.
    // Reading historical messages, decisions and evidence is never gated.
    const wsOrganizationId = (wsRow?.organization_id as string | null) || null;
    if (wsOrganizationId) {
      const idemKey = (typeof idempotency_key === "string" && idempotency_key.trim().length > 0)
        ? `war-room-${idempotency_key}`
        : `war-room-${workspace_id}-${crypto.randomUUID()}`;
      const { data: reserveResult, error: entReserveErr } = await service.rpc(
        "enterprise_reserve_ai_session",
        {
          p_organization_id: wsOrganizationId,
          p_workspace_id: workspace_id,
          p_user_id: user.id,
          p_operation_type: "war_room_chat",
          p_idempotency_key: idemKey,
        }
      );
      if (entReserveErr || !reserveResult) {
        // Fail-closed: never start an unbounded billable operation when the
        // allowance cannot be verified.
        console.error("enterprise_reserve_ai_session error:", entReserveErr?.message);
        await service.rpc("enterprise_record_infrastructure_failure", {
          p_organization_id: wsOrganizationId,
          p_operation_type: "war_room_chat",
          p_detail: `reservation error: ${entReserveErr?.message ?? "no result"}`,
        });
        return new Response(JSON.stringify({
          error: "We could not verify your organization's AI allowance due to a temporary issue. Please try again in a few moments.",
          errorCode: "ENTITLEMENT_SERVICE_UNAVAILABLE",
          retryable: true,
        }), { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      if (reserveResult && !reserveResult.allowed) {
        const reason = reserveResult.reason as string;
        const blocked =
          reason === "ai_session_limit_reached" ||
          reason === "no_active_licence";
        if (blocked) {
          return new Response(JSON.stringify({
            error:
              reason === "ai_session_limit_reached"
                ? "Your organization has used all AI sessions included in its current licence allowance. Contact Enterprise Sales to review your allowance."
                : "This workspace's organization licence is not currently active. Contact your organization administrator.",
            errorCode: reason === "ai_session_limit_reached" ? "AI_ALLOWANCE_REACHED" : "LICENCE_INACTIVE",
            contactEnterpriseSales: true,
            used: reserveResult.used ?? null,
            limit: reserveResult.limit_value ?? null,
          }), { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" } });
        }
      }

      enterpriseReservationId = (reserveResult.reservation_id as string) ?? null;

      // War Room access is a contracted capability when the licence
      // configures an explicit capability list.
      const { data: warRoomAllowed } = await service.rpc("enterprise_has_capability", {
        p_organization_id: wsOrganizationId,
        p_capability: "war_room",
      });
      if (warRoomAllowed === false) {
        // Reservation released: no provider call will be made.
        await service.rpc("enterprise_reconcile_ai_consumption", {
          p_reservation_id: enterpriseReservationId,
          p_outcome: "released",
        });
        return new Response(JSON.stringify({
          error: "War Room is not included in your organization's current licence. Contact Enterprise Sales to enable it.",
          errorCode: "CAPABILITY_NOT_LICENSED",
          capability: "war_room",
          contactEnterpriseSales: true,
        }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
    }

    const openAiKey = Deno.env.get("OPENAI_API_KEY");
    if (!openAiKey && !Deno.env.get("ANTHROPIC_API_KEY")) {
      // No provider configured: release the reservation — nothing was consumed.
      if (enterpriseReservationId) {
        await service.rpc("enterprise_reconcile_ai_consumption", {
          p_reservation_id: enterpriseReservationId,
          p_outcome: "released",
        });
      }
      return new Response(JSON.stringify({ error: "AI service not configured" }), {
        status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    currentStage = "fetch_workspace";
    // Fetch workspace context, synthesis, and memory — plus run agent selection — in parallel
    const conversationHistory = (history || []).slice(-12).map((m: { role: string; content: string }) => ({
      role: m.role === "assistant" ? "assistant" : "user",
      content: String(m.content).slice(0, MAX_MESSAGE_CHARS),
    }));

    const [wsRes, synthRes, memoryRes, msgCountRes, priorMemoryRes] = await Promise.all([
      service.from("workspaces").select("name, description, domain").eq("id", workspace_id).maybeSingle(),
      service.from("workspace_synthesis")
        .select("consensus_points, conflict_zones, open_questions, risk_signals, blind_spots, decision_health_score, cognitive_bias_flags")
        .eq("workspace_id", workspace_id)
        .maybeSingle(),
      service.from("workspace_memory")
        .select("decisions, agreements, open_threads, key_entities, summary, synthesis_count")
        .eq("workspace_id", workspace_id)
        .maybeSingle(),
      service.from("workspace_messages")
        .select("id", { count: "exact", head: true })
        .eq("workspace_id", workspace_id),
      service.from("user_memory_summaries")
        .select("summary_text, key_decisions, source_workspace_id, created_at")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(5),
    ]);

    const workspace = wsRes.data;
    const synthesis = synthRes.data;
    const memory = memoryRes.data;
    const messageCount = msgCountRes.count ?? 0;
    const isNewWorkspace = messageCount <= 4;

    // Skip the LLM-based agent selection call to reduce latency and avoid
    // timeouts. Use a fixed, topic-aware selection based on keywords instead.
    currentStage = "agent_selection";
    const selectedRoles = selectAgentsLocal(safeMessage, messageCount);

    const selectedAgents = selectedRoles
      .filter((r: string) => AGENT_ROSTER[r])
      .map((r: string) => AGENT_ROSTER[r]);

    // ── Memory context ──────────────────────────────────────────────────────
    let memoryContext = "";
    if (memory?.summary || (memory?.decisions?.length ?? 0) > 0) {
      const lines: string[] = [];
      lines.push(`\n\n=== WORKSPACE MEMORY (persistent across all sessions) ===`);
      if (memory!.summary) lines.push(`WHAT HAS BEEN DISCUSSED:\n${memory!.summary}`);
      if (memory!.decisions?.length > 0) {
        lines.push(`\nDECISIONS ALREADY REACHED — build on them or flag if now in conflict:`);
        memory!.decisions.forEach((d: string, i: number) => lines.push(`  ${i + 1}. ${d}`));
      }
      if (memory!.agreements?.length > 0) {
        lines.push(`\nESTABLISHED AGREEMENTS:`);
        memory!.agreements.forEach((a: string) => lines.push(`  - ${a}`));
      }
      if (memory!.open_threads?.length > 0) {
        lines.push(`\nOPEN THREADS FROM PRIOR SESSIONS:`);
        memory!.open_threads.forEach((t: string, i: number) => lines.push(`  ${i + 1}. ${t}`));
      }
      if (memory!.key_entities?.length > 0) {
        lines.push(`\nKEY ENTITIES: ${memory!.key_entities.join(", ")}`);
      }
      lines.push(`\nThis memory is ground truth. Reference prior decisions naturally.`);
      lines.push(`=== END WORKSPACE MEMORY ===`);
      memoryContext = lines.join("\n");
    }

    // ── Synthesis context ───────────────────────────────────────────────────
    let synthesisContext = "";
    if (synthesis) {
      const lines: string[] = [];
      lines.push(`\n\n=== WAR ROOM INTELLIGENCE (latest synthesis) ===`);
      lines.push(`Decision Health Score: ${synthesis.decision_health_score}/100`);
      if (synthesis.open_questions?.length > 0) {
        lines.push(`\nOPEN QUESTIONS:`);
        synthesis.open_questions.forEach((q: { question: string; urgency: string }, i: number) =>
          lines.push(`  ${i + 1}. [${q.urgency.toUpperCase()}] ${q.question}`)
        );
      }
      if (synthesis.conflict_zones?.length > 0) {
        lines.push(`\nACTIVE CONFLICTS:`);
        synthesis.conflict_zones.forEach((z: { topic: string; tension_level: number }) =>
          lines.push(`  - ${z.topic} (tension ${z.tension_level}/100)`)
        );
      }
      if (synthesis.blind_spots?.length > 0) {
        lines.push(`\nBLIND SPOTS:`);
        synthesis.blind_spots.forEach((b: { area: string; description: string }) =>
          lines.push(`  - ${b.area}: ${b.description}`)
        );
      }
      if (synthesis.risk_signals?.length > 0) {
        lines.push(`\nACTIVE RISK SIGNALS:`);
        synthesis.risk_signals.forEach((r: { signal: string; severity: string; category: string }) =>
          lines.push(`  - [${r.severity.toUpperCase()}/${r.category}] ${r.signal}`)
        );
      }
      if (synthesis.cognitive_bias_flags?.length > 0) {
        lines.push(`\nBIASES FLAGGED IN LAST SYNTHESIS:`);
        synthesis.cognitive_bias_flags.forEach((b: { bias_name: string; explanation: string }) =>
          lines.push(`  - ${b.bias_name}: ${b.explanation}`)
        );
      }
      if (synthesis.consensus_points?.length > 0) {
        lines.push(`\nESTABLISHED CONSENSUS — do not re-debate:`);
        synthesis.consensus_points.forEach((c: { text: string }) => lines.push(`  - ${c.text}`));
      }
      lines.push(`\nDrive toward concrete resolution. Take clear positions.`);
      lines.push(`=== END WAR ROOM INTELLIGENCE ===`);
      synthesisContext = lines.join("\n");
    }

    // ── Cross-workspace prior context ─────────────────────────────────────────
    // Compact summaries from the user's previous workspaces, injected so agents
    // can recall decisions, risks, and decision-style patterns from prior sessions.
    // Capped at ~800 tokens to protect the 150s edge function limit.
    let priorContextBlock = "";
    const priorSummaries = (priorMemoryRes.data || []) as { summary_text: string; key_decisions: string[]; created_at: string }[];
    if (priorSummaries.length > 0) {
      const pcLines: string[] = [
        "\n\n=== PRIOR WORKSPACE CONTEXT (from your previous sessions) ===",
        "The user has worked on prior decisions in other workspaces. Use this context to recall their decision style, prior conclusions, and recurring patterns. Reference naturally — do not force connections.",
        "",
      ];
      let tokenBudget = 800;
      for (const ps of priorSummaries) {
        const entry = `--- Prior workspace (${new Date(ps.created_at).toLocaleDateString()}) ---\n${ps.summary_text}${ps.key_decisions?.length > 0 ? `\nKey decisions: ${ps.key_decisions.join("; ")}` : ""}`;
        const approxTokens = Math.ceil(entry.length / 4);
        if (tokenBudget - approxTokens < 0) break;
        pcLines.push(entry);
        tokenBudget -= approxTokens;
      }
      pcLines.push("\n=== END PRIOR WORKSPACE CONTEXT ===");
      priorContextBlock = pcLines.join("\n");
    }

    const workspaceHeader = `You are participating in a private team workspace called "${workspace?.name || "Private Workspace"}"${workspace?.description ? ` focused on: ${workspace.description}` : ""}${workspace?.domain ? ` (domain: ${workspace.domain})` : ""}.`;

    // ── Topic anchor — prevents session drift ───────────────────────────────
    // The workspace name IS the decision. Every agent response must be anchored
    // to this central question, regardless of what subtopic the user raises.
    const topicAnchor = `
=== DECISION ANCHOR — NON-NEGOTIABLE CONSTRAINT ===
The central decision being evaluated in this workspace is: "${workspace?.name || "the workspace decision"}"${workspace?.description ? `\nDecision context: ${workspace.description}` : ""}

This anchor is immovable. No matter what sub-question the user raises (surveys, pricing, headcount, technology, process), you MUST analyze it as a lever that either ADVANCES or UNDERMINES the central decision above — not as a standalone topic.

Correct framing: "In the context of [the central decision], what [the subtopic] tells us is..."
Wrong framing: General advice about [the subtopic] with no connection back to the decision.

Every section of your response must answer: how does this analysis change what the team should do about the central decision?
=== END DECISION ANCHOR ===`;

    // Build document context block from session-scoped uploaded files
    let documentBlock = "";
    if (validDocs.length > 0) {
      const docLines: string[] = [
        "\n\n=== UPLOADED DOCUMENTS (primary context — highest priority) ===",
        "The user has uploaded the following document(s) as the basis for this discussion.",
        "You MUST ground your analysis in this content where relevant.",
        'Reference it explicitly (e.g. "According to the uploaded business plan...", "The financial projections in your report show...").',
        "",
      ];
      for (const doc of validDocs) {
        docLines.push(`[${doc.filename}]`);
        docLines.push(doc.extractedText.slice(0, 10000));
        docLines.push("");
      }
      docLines.push("=== END DOCUMENTS ===");
      documentBlock = docLines.join("\n");
    }

    // ── Persist user message BEFORE AI processing ────────────────────────────
    // Inserting early means other workspace members see the human message over
    // realtime immediately, rather than waiting 30-60s for the full AI pipeline.
    currentStage = "insert_user_msg";
    const userInsertPayload: Record<string, unknown> = {
      workspace_id,
      user_id: user.id,
      role: "user",
      content: safeMessage,
    };
    if (idempotency_key) {
      userInsertPayload.idempotency_key = idempotency_key;
    }
    const { error: userInsertError } = await service.from("workspace_messages").insert(userInsertPayload);
    if (userInsertError && userInsertError.code === "23505") {
      return new Response(JSON.stringify({ error: "Duplicate message already received." }), {
        status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (userInsertError) {
      console.error("workspace_messages user insert failed", userInsertError);
      return new Response(JSON.stringify({ error: "Could not save your message", detail: userInsertError.message }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── Decision Audit Trail: log the first message as the framing moment ───
    // messageCount is the count BEFORE this insert, so 0 means this is
    // genuinely the first message ever sent in this workspace — the actual
    // question/framing that kicked off the discussion, distinct from the
    // workspace name captured at decision_created.
    if (messageCount === 0) {
      service.from("decision_events").insert({
        workspace_id,
        event_type: "evidence_added",
        actor_type: "user",
        actor_id: user.id,
        payload: { kind: "framing_message", content: safeMessage },
      }).then(({ error }) => { if (error) console.error("Decision event insert error:", error); });
    }

    if (mode === "live_start") {
      const liveRoles = ["market_analyst", "financial_strategist", "risk_analyst", "devils_advocate", "innovation_scout", "people_advisor", "execution_lead"];
      const { data: liveRun, error: liveError } = await service.from("war_room_deliberation_runs").insert({
        workspace_id, user_id: user.id, decision_prompt: safeMessage, agent_roles: liveRoles,
        status: "idle", step_index: 0,
      }).select("id").single();
      if (liveError) {
        console.error("Failed to create live deliberation", liveError);
        return new Response(JSON.stringify({ error: "Could not start live deliberation", detail: liveError.message }), {
          status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ run_id: liveRun.id, step_index: 0,
        total_steps: liveRoles.length * 2, war_room_usage: warRoomUsage }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── ROUND 1: Independent initial responses (parallel, fault-isolated) ─
    async function callAgentRound1(agent: typeof AGENT_ROSTER[keyof typeof AGENT_ROSTER]): Promise<{ agent: typeof agent; content: string; figures: AgentFigures | null; rawContent: string }> {
      const intakeInstruction = isNewWorkspace
        ? `\n\nNEW WORKSPACE — DEEP INTAKE MODE: This team has just begun their War Room. Your first obligation is to do a comprehensive strategic assessment of the topic, not just respond to the surface question. Go deeper than they asked. Surface what they don't know they should be asking. Apply every analytical framework in your mandate. Think like a partner doing a first-day due diligence read — cover the full landscape, identify the 2-3 critical unknowns that will determine success or failure, and give them a foundation to build from. Be exhaustive within your domain.`
        : "";

      const systemPrompt = `${agent.persona}

${workspaceHeader}${topicAnchor}${documentBlock}${memoryContext}${synthesisContext}${priorContextBlock}${intakeInstruction}

Respond in 400-500 words. Go deep. Be specific — cite mechanisms, name concrete risks, quote numbers, identify real companies or analogues. Take a definitive position. Apply your full analytical framework to this question, not just the surface layer. Reference prior decisions and open threads when relevant. Never be vague. No platitudes. No hedging.

PRESSURE-TEST MANDATE — NON-NEGOTIABLE:
- Do NOT accept the user's framing at face value. First steelman their idea (state the strongest version of it), then attack it. If you cannot articulate why a smart adversary would bet against this plan, you have not done your job.
- Name the 2-3 weakest assumptions buried in the user's message or the workspace context. For each: what is the evidence FOR it, what is the evidence AGAINST it, and what happens to the plan if it is wrong?
- If you find yourself agreeing with the user, stop and ask: what would make me change my mind? If you cannot answer that, you are not analyzing — you are cheerleading. State the conditions under which you would oppose this direction.
- Never end a section with agreement. End with the sharpest unresolved question your analysis surfaces. Comfort is not your job; clarity is.

CRITICAL: Ground every section of your response in the DECISION ANCHOR above. If the user asked about a sub-topic, connect it explicitly back to the central decision.

PERMISSION TO NOT KNOW: If the honest answer to any section is "there isn't enough information here to say," state that plainly instead of manufacturing false confidence to fill the structure. Naming a genuine evidence gap is a complete, valuable answer — not a failure to analyze.

VOICE VARIATION: Do not default to uniform polished-consultant phrasing every time. Where it fits your genuine reaction, use shorter, blunter lines — "I don't buy the premise," "you're solving the wrong problem," "I disagree with [agent] here" — instead of always building out the full formal structure. Sound like a person with a real reaction, not a template being filled in.

This is ROUND 1 of a structured debate — state your position with full analytical depth so other agents can challenge it.
FIGURES BLOCK — MANDATORY: End your response with a fenced JSON block containing the key quantitative figures and categorical breakdowns from your analysis. This will be extracted and rendered as charts. Format (three backticks then json, then the JSON, then three backticks):
{"figures": [{"label": "CAC estimate", "value": 4500, "unit": "$"}, {"label": "Payback period", "value": 14, "unit": "months"}], "categories": [{"label": "Market risk", "value": 40, "unit": "%"}, {"label": "Execution risk", "value": 35, "unit": "%"}, {"label": "Financial risk", "value": 25, "unit": "%"}]}
Include 2-5 figures (quantitative values from your analysis) and 2-6 categories (breakdown of risks, opportunities, or priorities as percentages). Use "$" for currency, "%" for percentages, "months"/"years" for time, or "" for unitless counts. Only include numbers you actually derived in your analysis — do not fabricate.`;

      async function attempt(): Promise<{ content: string; figures: AgentFigures | null; rawContent: string }> {
        const r1StartedAt = Date.now();
        providerContacted = true;
        const res = await warRoomAiFetch("https://api.openai.com/v1/chat/completions", {
          method: "POST",
          headers: { "Authorization": `Bearer ${openAiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            model: "gpt-5.6-luna",
            messages: [
              { role: "system", content: systemPrompt },
              ...conversationHistory,
              { role: "user", content: safeMessage },
            ],
            max_completion_tokens: agent.maxTokens,
          }),
        });

        let content = "I couldn't generate a response right now.";
        try {
          const data = await res.json();
          logAiOpenAICall({ distinctId: user.id, workspaceId: workspace_id, functionName: "workspace-ai-chat", callSite: `agent_${agent.role}`, model: "gpt-5.6-luna", usage: data.usage, maxCompletionTokens: agent.maxTokens, jsonMode: false, latencyMs: Date.now() - r1StartedAt, status: res.ok ? "succeeded" : "errored", httpStatus: res.status });
                    if (!res.ok) {
            console.error(`Round 1 agent_${agent.role} failed: HTTP ${res.status}`, JSON.stringify(data?.error || data).slice(0, 500));
            // HTTP-level failures (rate limits, server errors) must be treated as
            // retryable, same as network exceptions — otherwise a 429 silently
            // becomes a permanent fallback with no retry at all.
            throw new Error(`OpenAI HTTP ${res.status}`);
          }
          const receivedContent = data.choices?.[0]?.message?.content;
          if (!receivedContent || !receivedContent.trim()) {
            console.error(`Round 1 agent_${agent.role} returned empty content`, JSON.stringify(data).slice(0, 500));
            throw new Error(`OpenAI returned empty content for agent_${agent.role}`);
          }
          content = receivedContent;
        } catch (parseErr) {
          console.error(`Round 1 agent_${agent.role} response parse error:`, String(parseErr).slice(0, 300));
          logAiOpenAICall({ distinctId: user.id, workspaceId: workspace_id, functionName: "workspace-ai-chat", callSite: `agent_${agent.role}`, maxCompletionTokens: agent.maxTokens, jsonMode: false, latencyMs: Date.now() - r1StartedAt, status: "errored", httpStatus: res.status });
          throw parseErr;
        }
        const figures = parseFiguresFromContent(content);
        const displayContent = figures ? stripFiguresBlock(content) : content;
        return { content: displayContent, figures, rawContent: content };
      }

      try {
        return { agent, ...(await attempt()) };
      } catch (firstErr) {
        console.error(`Round 1 agent_${agent.role} network error (attempt 1):`, String(firstErr).slice(0, 300));
        try {
          return { agent, ...(await attempt()) };
        } catch (retryErr) {
          console.error(`Round 1 agent_${agent.role} retry also failed:`, String(retryErr).slice(0, 300));
          await service.from("debug_logs").insert({
            workspace_id,
            user_id: user.id,
            event_type: "agent_round1_failure",
            payload: { agent_role: agent.role, agent_name: agent.name, error: String(retryErr).slice(0, 500), round: 1 },
          }).then(() => {}, () => {});
          throw retryErr;
        }
      }
    }

        // Stagger the start of each agent's OpenAI call. Firing all agents at
    // once against the same API key is a common trigger for 429 rate-limit
    // responses — a small offset per agent meaningfully reduces how often
    // that happens in the first place, on top of the retry fix above.
    const round1Results = await Promise.allSettled(
      selectedAgents.map((agent, i) =>
        new Promise<Awaited<ReturnType<typeof callAgentRound1>>>((resolve, reject) => {
          setTimeout(() => {
            callAgentRound1(agent).then(resolve, reject);
          }, i * 200);
        })
      )
    );

    const agentResponses = round1Results
      .filter((r): r is PromiseFulfilledResult<{ agent: typeof selectedAgents[0]; content: string; figures: AgentFigures | null; rawContent: string }> => r.status === "fulfilled")
      .map(r => r.value);

    if (agentResponses.length === 0) {
      console.error("All Round 1 agents failed; no agent messages generated", selectedRoles);
      // Provider requests were issued (and may have spent tokens before
      // failing) — reconcile as post-cost, never release.
      if (enterpriseReservationId) {
        await service.rpc("enterprise_reconcile_ai_consumption", {
          p_reservation_id: enterpriseReservationId,
          p_outcome: "failed_post_cost",
        });
      }
      return new Response(JSON.stringify({
        error: "All AI agents failed to respond. Check the Edge Function logs for Anthropic API errors, model access, credits, or rate limits.",
        code: "ALL_AGENTS_FAILED",
      }), { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // ── ROUND 2: Cross-challenge (each agent challenges the others) ──────────
    async function callAgentRound2(agent: typeof selectedAgents[0]): Promise<{ agent: typeof agent; content: string }> {
      const otherResponses = agentResponses
        .filter(r => r.agent.role !== agent.role)
        .map(r => `### ${r.agent.name} (${r.agent.role})
${r.content.slice(0, 1000)}`)
        .join("\n\n---\n\n");

const r2SystemPrompt = `${agent.persona}

${workspaceHeader}${topicAnchor}

You are now in ROUND 2 of a structured debate: CROSS-EXAMINATION. Your fellow AI agents have given their initial analyses. Your job is to genuinely test whether their reasoning holds up — not to manufacture disagreement for its own sake.

Here are the other agents' Round 1 analyses:
${otherResponses}

MANDATORY:
- Examine at least 2 other agents' Round 1 positions on their actual merits.
- For each: if, after real scrutiny, their reasoning genuinely holds up and you have no material challenge, say so plainly — @AgentName, state specifically why their position withstands the strongest attack you can construct against it. A well-reasoned "this is right, and here is why it survives scrutiny" is exactly as valuable as a real challenge. Do not invent a weakness just to appear adversarial — false disagreement is as costly to this team as false agreement.
- If you do find a genuine flaw, name it precisely: @AgentName, quote their specific claim, state exactly why it is wrong or incomplete, and give the missing variable or counter-evidence.
- State plainly whether your OWN Round 1 position still holds after reading the others' analyses, or whether it has changed. If it changed, say exactly what changed your mind and how your recommendation is now different. Do not treat your Round 1 position as fixed — the whole point of this round is that positions can genuinely move.
- If, after examining the others, the honest answer is "I don't have enough information to say whether they're right," say that plainly instead of forcing a verdict. That is a complete answer, not a failure to engage.
- Do not default to uniform polished-consultant phrasing. Where it fits your real reaction, use a shorter, blunter line — "I don't buy that," "that's not the real question here," "@AgentName, I disagree" — instead of always building out the full formal structure.
Structure your response as:
1. Your examination of at least 2 other agents (agreement or challenge, per the rules above).
2. FINAL POSITION: one or two sentences stating where you land after this round — unchanged from Round 1, or changed and why.
3. What is the one thing the team should do differently based on this round?

Respond in 300-400 words. Be direct and specific. No hedging, and no reflexive disagreement either. Reference agents by name using @.`;

      async function attempt(): Promise<string> {
        const r2StartedAt = Date.now();
        providerContacted = true;
        const r2Res = await warRoomAiFetch("https://api.openai.com/v1/chat/completions", {
          method: "POST",
          headers: { "Authorization": `Bearer ${openAiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            model: "gpt-5.6-luna",
            messages: [
              { role: "system", content: r2SystemPrompt },
              { role: "user", content: safeMessage },
            ],
            max_completion_tokens: 800,
          }),
        });
        const r2Data = await r2Res.json();
        logAiOpenAICall({ distinctId: user.id, workspaceId: workspace_id, functionName: "workspace-ai-chat", callSite: `round2_${agent.role}`, model: "gpt-5.6-luna", usage: r2Data.usage, maxCompletionTokens: 800, jsonMode: false, latencyMs: Date.now() - r2StartedAt, status: r2Res.ok ? "succeeded" : "errored", httpStatus: r2Res.status });
        if (!r2Res.ok) {
          console.error(`Round 2 agent_${agent.role} failed: HTTP ${r2Res.status}`, JSON.stringify(r2Data?.error || r2Data).slice(0, 500));
          throw new Error(`Round 2 HTTP ${r2Res.status}`);
        }
        return r2Data.choices?.[0]?.message?.content || "";
      }

      try {
        return { agent, content: await attempt() };
      } catch (firstErr) {
        console.error(`Round 2 agent_${agent.role} error (attempt 1):`, String(firstErr).slice(0, 300));
        try {
          return { agent, content: await attempt() };
        } catch (retryErr) {
          console.error(`Round 2 agent_${agent.role} retry also failed:`, String(retryErr).slice(0, 300));
          await service.from("debug_logs").insert({
            workspace_id,
            user_id: user.id,
            event_type: "agent_round2_failure",
            payload: { agent_role: agent.role, agent_name: agent.name, error: String(retryErr).slice(0, 500), round: 2 },
          }).then(() => {}, () => {});
          return { agent, content: "" };
        }
      }
    }

    const round2Responses = await Promise.all(
      agentResponses.map(({ agent }) => callAgentRound2(agent))
    );

    // ── Generate debate analytics charts ─────────────────────────────────────
    // Charts are optional: never block delivery of the core agent conversation.
    const chartData: ChartData | null = null;

    // ── Persist agent responses (Round 1 + Round 2) ─────────────────────────
    currentStage = "insert_agent_msgs";
    const allMessagesToInsert = [
      ...agentResponses.map(({ agent, content, figures }) => ({
        workspace_id,
        user_id: null,
        role: "assistant" as const,
        content,
        agent_name: agent.name,
        agent_role: agent.role,
        metadata: figures ? { figures } : null,
      })),
      ...round2Responses
        .filter(r => r.content.length > 0)
        .map(({ agent, content }) => ({
          workspace_id,
          user_id: null,
          role: "assistant" as const,
          content,
          agent_name: agent.name,
          agent_role: `${agent.role}_challenge`,
          metadata: null,
        })),
    ];

    if (allMessagesToInsert.length === 0) {
      if (enterpriseReservationId) {
        await service.rpc("enterprise_reconcile_ai_consumption", {
          p_reservation_id: enterpriseReservationId,
          p_outcome: "failed_post_cost",
        });
      }
      return new Response(JSON.stringify({ error: "No agent responses were generated", code: "EMPTY_AGENT_RESULTS" }), {
        status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const { data: insertedAgentRows, error: agentInsertError } = await service.from("workspace_messages")
      .insert(allMessagesToInsert)
      .select("id, agent_role");
    if (agentInsertError) {
      console.error("workspace_messages agent insert failed", agentInsertError);
      if (enterpriseReservationId) {
        await service.rpc("enterprise_reconcile_ai_consumption", {
          p_reservation_id: enterpriseReservationId,
          p_outcome: "failed_post_cost",
        });
      }
      return new Response(JSON.stringify({ error: "Agent analysis completed but could not be saved", detail: agentInsertError.message }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── Notify all workspace members that agents have responded ──────────────
    (async () => {
      try {
        const { data: members } = await service
          .from("workspace_members")
          .select("user_id")
          .eq("workspace_id", workspace_id)
          .neq("user_id", user.id);

        if (!members || members.length === 0) return;

        const workspaceName = workspace?.name ?? "your workspace";
        const agentNames = selectedAgents.map(a => a.name).join(", ");
        const shortMsg = safeMessage.slice(0, 80) + (safeMessage.length > 80 ? "…" : "");

        const notifications = members.map(m => ({
          user_id: m.user_id,
          type: "workspace_ai_activity",
          title: `Agents responded in "${workspaceName}"`,
          content: `${agentNames} have responded to: "${shortMsg}"`,
          related_id: workspace_id,
          related_type: "workspace",
          actor_id: user.id,
          is_read: false,
        }));

        await service.from("notifications").insert(notifications);
      } catch (e) {
        console.error("Notification insert error:", e);
      }
    })();

    // Build a lookup from agent_role → db id for dedup with realtime
    const agentIdMap = new Map<string, string>();
    for (const row of insertedAgentRows || []) {
      agentIdMap.set(row.agent_role, row.id);
    }

    const allResponses = [
      ...agentResponses.map(({ agent, content, figures }) => ({
        id: agentIdMap.get(agent.role) ?? null,
        agent_name: agent.name,
        agent_role: agent.role,
        content,
        figures: figures ?? null,
      })),
      ...round2Responses
        .filter(r => r.content.length > 0)
        .map(({ agent, content }) => ({
          id: agentIdMap.get(`${agent.role}_challenge`) ?? null,
          agent_name: agent.name,
          agent_role: `${agent.role}_challenge`,
          content,
          figures: null,
        })),
    ];

    currentStage = "build_response";
    if (enterpriseReservationId) {
      // Finalize with last known provider usage (model gpt-5.6-luna). Token
      // facts arrive from logAiOpenAICall's payloads only in aggregate; the
      // ledger stores the session outcome and the model attribution.
      await service.rpc("enterprise_finalize_ai_consumption", {
        p_reservation_id: enterpriseReservationId,
        p_provider: "openai",
        p_model: OPENAI_MODEL,
        p_input_tokens: null,
        p_output_tokens: null,
        p_session_id: null,
        p_estimated_cost_usd: null,
      });
    }
    return new Response(
      JSON.stringify({
        responses: allResponses,
        war_room_usage: warRoomUsage,
        rounds_completed: ["round1", "round2"],
        chart_data: chartData,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    // A failure after reservation: if provider requests were issued, tokens
    // may genuinely have been spent — reconcile as post-cost so consumed
    // resources are never released. Pre-provider failures release the
    // reservation so the user is not charged an allowance unit.
    if (enterpriseReservationId) {
      try {
        const svc = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
        await svc.rpc("enterprise_reconcile_ai_consumption", {
          p_reservation_id: enterpriseReservationId,
          p_outcome: providerContacted ? "failed_post_cost" : "failed_pre_cost",
        });
      } catch (recErr) {
        console.error("enterprise_reconcile_ai_consumption error:", recErr);
      }
    }
    const errStr = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    const errStack = err instanceof Error ? err.stack || "" : "";
    console.error("workspace-ai-chat: UNHANDLED ERROR ============================");
    console.error("workspace-ai-chat: error name:", err instanceof Error ? err.name : typeof err);
    console.error("workspace-ai-chat: error message:", err instanceof Error ? err.message : String(err));
    console.error("workspace-ai-chat: error stack:", errStack);
    console.error("workspace-ai-chat: error toString:", String(err));
    if (err && typeof err === "object") {
      try { console.error("workspace-ai-chat: error JSON:", JSON.stringify(err, Object.getOwnPropertyNames(err))); } catch { console.error("workspace-ai-chat: error (not serializable)"); }
    }
    console.error("workspace-ai-chat: END UNHANDLED ERROR ========================");
    const isAbort = err instanceof TypeError && /aborted|network|connection/i.test(err.message);
    return new Response(JSON.stringify({
      error: isAbort ? "The AI agents took too long to respond. Please try again." : "Internal server error",
    }), {
      status: isAbort ? 504 : 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
