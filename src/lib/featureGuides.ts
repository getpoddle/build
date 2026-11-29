// Centralized, reusable product guidance for every major Poddle capability.
// One source of truth for explanations, distinctions and connections — no
// duplicated explanatory content across components. Rendered by the
// FeatureGuide component; content is static (no AI calls).

export interface GuideSection {
  /** The 'How this works' expandable body, plain English, 1-3 sentences each. */
  how: string[];
  /** Other Poddle capabilities this one connects to. */
  connects: string[];
}

export interface FeatureGuideContent {
  id: string;
  /** One-sentence answer to "What does this feature do?" */
  what: string;
  why: string;
  when: string;
  requires: string;
  next: string;
  /** Detailed section shown in the expandable "How this works" area. */
  details: GuideSection;
  /** Distinguished-against notes, e.g. "Decision Policies defines the rule; this feature shows how it applies." */
  distinguishes?: { other: string; note: string }[];
}

export const FEATURE_GUIDES: Record<string, FeatureGuideContent> = {
  overview: {
    id: 'overview',
    what: 'Understand what requires your attention and where to take action.',
    why: 'Attention is the scarcest resource in decision governance. This page consolidates what is outstanding across your decisions, approvals and organizations so you never have to hunt for it.',
    when: 'Use it as your starting point each session to find open approvals, overdue obligations and decisions waiting on you.',
    requires: 'A signed-in account. Content reflects only decisions and approvals you are authorized to see.',
    next: 'From here you can open a decision record, review a pending approval or jump to the relevant governance page.',
    details: {
      how: [
        'Cards and lists are generated from the same live data that backs the pages they link to.',
        'Every item links to the page where the action can actually be completed.',
      ],
      connects: ['decision-ledger', 'approvals', 'decision-assurance'],
    },
  },
  'decision-ledger': {
    id: 'decision-ledger',
    what: 'Register, locate and review consequential decisions.',
    why: 'Consequential decisions deserve a permanent, findable record rather than scattered notes and messages.',
    when: 'Use it whenever a decision deserves an institutional record — at registration, and later to locate and review it.',
    requires: 'Workspace membership. Registration requires the decision title and category.',
    next: 'Open a registered decision to deliberate, assign ownership, attach evidence and eventually obtain authorization.',
    details: {
      how: [
        'Each entry opens the full Decision Record, where every capability operates on that single decision.',
        'Registration creates the decision container; governance requirements attach to it as you work.',
      ],
      connects: ['decision-record', 'war-room', 'decision-map'],
    },
  },
  'decision-record': {
    id: 'decision-record',
    what: 'The single, permanent record of one decision: context, evidence, governance, approvals, versions and outcomes.',
    why: 'Every other capability operates on a decision through its record — keeping it complete is what makes the trail, the assurance checks and the outcome measurements trustworthy.',
    when: 'Open it when you register a decision and return to it at every step: attaching evidence, checking governance status, submitting for approval and recording results.',
    requires: 'Workspace membership. Editing and approval actions depend on your role and the decision\u2019s lifecycle stage.',
    next: 'Satisfy any policy prerequisites on the Governance tab, then submit for approval; after authorization, record outcome measurements.',
    details: {
      how: [
        'The Overview tab shows the lifecycle, the Decision Journey and summaries; each tab covers one concern.',
        'Lifecycle stages: draft, under review, approved or rejected, with owner sign-off as a separate, explicit pathway.',
        'Every change is versioned and traced on the Decision Trail.',
      ],
      connects: ['decision-ledger', 'war-room', 'approvals', 'decision-trail'],
    },
  },
  'war-room': {
    id: 'war-room',
    what: 'Explore complex decisions through structured multi-agent deliberation.',
    why: 'Complex decisions benefit from structured, adversarial analysis before humans commit.',
    when: 'Use it for decisions with real consequences, ambiguity or competing options.',
    requires: 'A registered decision and, for full sessions, available usage quota.',
    next: 'Recorded deliberation feeds the decision\u2019s governance evaluation, confidence and replay history.',
    details: {
      how: [
        'Seven specialized agents debate the decision in structured rounds; you guide the session.',
        'The output is decision intelligence, not authorization — human approval remains a separate, explicit step.',
      ],
      connects: ['decision-record', 'quick-analysis', 'decision-replay'],
    },
  },
  'quick-analysis': {
    id: 'quick-analysis',
    what: 'Obtain structured decision intelligence without extensive deliberation.',
    why: 'Not every decision warrants a full multi-agent session, but most benefit from structured analysis.',
    when: 'Use it when you need a fast, structured view of a decision\u2019s strengths, risks and confidence.',
    requires: 'A registered decision.',
    next: 'For deeper treatment, escalate the same decision to a War Room deliberation.',
    details: {
      how: ['A single structured analysis run produces confidence, risks and recommendations in one pass.'],
      connects: ['war-room', 'decision-record'],
    },
  },
  'decision-map': {
    id: 'decision-map',
    what: 'Understand the relationships between decision options, reasoning and supporting information.',
    why: 'Decisions are easier to defend when their structure — options, reasons, evidence — is visible as a map rather than prose.',
    when: 'Use it to review how options, reasoning and evidence hang together before or after deliberation.',
    requires: 'A registered decision; richer maps with deliberation or evidence attached.',
    next: 'Use the map to spot unsupported options or unexamined reasoning, then address them in the record or War Room.',
    details: {
      how: ['The map is generated from the decision\u2019s actual recorded options, reasoning and evidence links.'],
      connects: ['decision-record', 'evidence'],
    },
  },
  ownership: {
    id: 'ownership',
    what: 'Establish accountable decision owners and responsibilities.',
    why: 'Decisions without a named accountable owner stall; ownership makes responsibility explicit.',
    when: 'Use it when registering or preparing a consequential decision for authorization.',
    requires: 'A decision category with an owner (and optionally a backup) recorded for the workspace.',
    next: 'Policies can require an accountable owner before submission; ownership also feeds the decision journey.',
    details: {
      how: ['Owners are recorded per decision category; policies refer to them by category.'],
      connects: ['decision-policies', 'decision-record'],
    },
  },
  evidence: {
    id: 'evidence',
    what: 'Register, link and review supporting evidence and its verification status.',
    why: 'Claims without verifiable support are weak; evidence gives decisions an auditable basis.',
    when: 'Use it to attach files and claims to a decision and track their verification status over time.',
    requires: 'A registered decision; verification is recorded by authorized reviewers.',
    next: 'Policies can require supporting evidence before submission; verification status feeds the Decision Trail.',
    details: {
      how: [
        'Each claim gets an identifier, a lifecycle and an immutable version history.',
        'Verification records who verified what and when; expiry keeps status honest over time.',
      ],
      connects: ['decision-record', 'decision-trail', 'decision-policies'],
    },
  },
  'decision-policies': {
    id: 'decision-policies',
    what: 'Define institutional requirements that govern decision authorization.',
    why: 'Institutions need consistent rules — owner accountability, evidence, risk assessment, approval thresholds — not case-by-case judgement.',
    when: 'Use them to encode what must be true before consequential decisions can be authorized.',
    requires: 'Organization ownership or administration to create and edit policies.',
    next: 'Active policies are evaluated automatically per decision; unmet requirements appear as blockers in its Governance tab.',
    details: {
      how: [
        'A policy states requirements for decision categories, financial thresholds and risk classes.',
        'Each edit creates a new immutable version; in-flight approval cycles keep the version they started with.',
        'This is the rulebook — how a rule applies to one decision is shown in that decision\u2019s Governance tab.',
      ],
      connects: ['decision-governance', 'delegation-of-authority', 'approvals'],
    },
    distinguishes: [
      { other: 'decision-governance', note: 'Policies define institutional rules; Governance shows how those rules apply to one specific decision.' },
    ],
  },
  'decision-governance': {
    id: 'decision-governance',
    what: 'Understand which policies apply to an individual decision and which requirements remain outstanding.',
    why: 'A decision\u2019s obligations are only useful when visible where the work happens.',
    when: 'Use it on any governed decision to see what is satisfied, outstanding or blocked before seeking authorization.',
    requires: 'A governed decision with applicable organizational policies.',
    next: 'Resolve outstanding items in their own tabs — evidence, ownership, outcome commitments — then proceed to approvals.',
    details: {
      how: [
        'The Governance tab restates the persisted evaluation of the bound policy versions for this decision.',
        'It never re-evaluates silently; what you see is the recorded evaluation.',
      ],
      connects: ['decision-policies', 'decision-record', 'approvals'],
    },
    distinguishes: [
      { other: 'decision-policies', note: 'Policies are the rulebook; Governance is the per-decision application of those rules.' },
    ],
  },
  'delegation-of-authority': {
    id: 'delegation-of-authority',
    what: 'Delegation of Authority defines who is empowered to authorize particular decisions within your organization, including the applicable financial limits, decision categories and validity periods.',
    why: 'Authorization by assumption is how limits get exceeded silently. Making the delegation explicit — who, up to how much, for which categories, until when — turns authority into something auditable.',
    when: 'Use it to confer, review and revoke authorization power explicitly rather than by assumption.',
    requires: 'Organization ownership to grant or revoke; the grantee must already be an organization member.',
    next: 'Grants become mandatory authorization requirements when an applicable decision policy requires institutional authority; approvals then verify them automatically.',
    details: {
      how: [
        'A grant names one member, a configurable title, financial or non-financial scope, categories, an optional financial ceiling with currency, and a validity period.',
        'Grants never combine: one grant must cover a decision on its own. Currencies are never converted.',
        'Authorization under a grant is recorded with an immutable snapshot of the grant\u2019s conditions at that moment; later amendments never change historical authorizations.',
        'An authority grant does not itself confer workspace access; approver eligibility rules still apply.',
      ],
      connects: ['decision-policies', 'approvals', 'decision-trail'],
    },
    distinguishes: [
      { other: 'ownership', note: 'Ownership establishes accountability for a decision. Authority establishes the power to authorize it.' },
      { other: 'approvals', note: 'Authority establishes who is eligible to authorize. Approvals record the actual authorization event.' },
    ],
  },
  approvals: {
    id: 'approvals',
    what: 'Review and formally authorize decisions through eligible approval workflows.',
    why: 'Formal authorization by eligible, independent humans is the act that makes a decision institutionally binding.',
    when: 'Use it when a prepared decision is ready — or when you are assigned to review one.',
    requires: 'Approver eligibility (workspace owner or admin), independence from the submitter, and, when a policy requires it, valid institutional authority.',
    next: 'Recorded approvals bind the exact decision version, evidence and commitments reviewed; they flow into the Decision Trail.',
    details: {
      how: [
        'Single-approver, multi-approver and (in the smallest teams) owner sign-off pathways are supported.',
        'When a policy requires institutional authority, each approver\u2019s grant is verified at submission and again at approval and at final authorization.',
        'Approving binds the exact decision version you reviewed; later changes force re-submission.',
      ],
      connects: ['decision-governance', 'delegation-of-authority', 'decision-trail'],
    },
    distinguishes: [
      { other: 'delegation-of-authority', note: 'Authority establishes eligibility; Approvals record the actual authorization.' },
    ],
  },
  'decision-trail': {
    id: 'decision-trail',
    what: 'Understand the chronological record of decision-related events.',
    why: 'Accountability requires a trusted, ordered record of what happened, who acted and when.',
    when: 'Use it to audit a decision\u2019s history — submissions, approvals, evidence changes, outcomes.',
    requires: 'No setup; the trail is recorded automatically from server-generated events.',
    next: 'Use the trail as the evidence base for audits, assurance reviews and replays.',
    details: {
      how: [
        'Events are written server-side with actor identity and cannot be forged from the client.',
        'Authority verification records and version bindings are preserved through trusted server-generated records.',
      ],
      connects: ['decision-record', 'evidence', 'decision-replay'],
    },
    distinguishes: [
      { other: 'evidence', note: 'Evidence supports the decision; the Trail records what happened.' },
      { other: 'decision-replay', note: 'The Trail records events; Replay revisits the deliberation process.' },
    ],
  },
  'decision-replay': {
    id: 'decision-replay',
    what: 'Revisit the development of a decision and its deliberation history.',
    why: 'Understanding why a decision looked right at the time requires seeing the deliberation, not just the outcome.',
    when: 'Use it to review how understanding evolved across a War Room session or a decision\u2019s life.',
    requires: 'A decision with recorded deliberation or version history.',
    next: 'Compare the reasoning at decision time against later outcomes to improve future decisions.',
    details: {
      how: ['Replay reconstructs the deliberation timeline from persisted session data — nothing is re-run or re-generated.'],
      connects: ['war-room', 'decision-trail'],
    },
    distinguishes: [
      { other: 'decision-trail', note: 'The Trail records events; Replay revisits the deliberation process behind them.' },
    ],
  },
  'decision-assurance': {
    id: 'decision-assurance',
    what: 'Identify outstanding prerequisites, authorization blockers, overdue obligations and recorded exceptions.',
    why: 'Governance only works when gaps are found and resolved, not silently missed.',
    when: 'Use it to review, across your organization, which decisions have outstanding requirements or exceptions.',
    requires: 'Organization owner or administrator access; findings derive from persisted evaluations and lifecycle state.',
    next: 'Open the decision and the component responsible for resolving each finding directly from the finding card.',
    details: {
      how: [
        'Findings are computed deterministically from persisted evaluations, lifecycles and outcome state — never re-evaluated or invented.',
        'Drafts show preparation gaps, not violations; exceptions are recorded, not assumed.',
      ],
      connects: ['decision-governance', 'decision-record', 'decision-exposure'],
    },
    distinguishes: [
      { other: 'decision-exposure', note: 'Assurance identifies governance requirements and exceptions; Exposure highlights recorded commitments and obligations.' },
    ],
  },
  'decision-exposure': {
    id: 'decision-exposure',
    what: 'Understand recorded commitments and obligations requiring institutional attention.',
    why: 'Financial commitments outlive the moment of signing; exposure keeps their scale and currency visible.',
    when: 'Use it to review the organization\u2019s committed amounts by currency and authorization state.',
    requires: 'Organization owner or administrator access; data comes from recorded financial commitments.',
    next: 'Open the corresponding commitment or the decision that carries it to act.',
    details: {
      how: [
        'Amounts are grouped strictly per currency — never converted or combined.',
        'Commitments are shown as commitments, never as realized spending or losses.',
      ],
      connects: ['decision-assurance', 'decision-record'],
    },
    distinguishes: [
      { other: 'decision-assurance', note: 'Assurance identifies governance requirements and exceptions; Exposure highlights recorded commitments and obligations.' },
    ],
  },
  'decision-insights': {
    id: 'decision-insights',
    what: 'Understand personal decision-making patterns and assessments.',
    why: 'Individual judgement improves with feedback about its own patterns.',
    when: 'Use it to review your own tendencies — confidence, risk posture, follow-through.',
    requires: 'Your own recorded decision history; only you see your personal intelligence.',
    next: 'Compare against organizational patterns where you hold governance access.',
    details: {
      how: ['Personal intelligence is computed from your own decisions and visible only to you.'],
      connects: ['pattern-intelligence', 'overview'],
    },
    distinguishes: [
      { other: 'pattern-intelligence', note: 'Decision Insights is personal; Pattern Intelligence provides appropriately authorized organizational analytics.' },
    ],
  },
  'pattern-intelligence': {
    id: 'pattern-intelligence',
    what: 'Understand recurring institutional decision-making patterns within authorized organizational boundaries.',
    why: 'Organizations repeat patterns — good and bad — without seeing them; institutional intelligence makes them visible.',
    when: 'Use it as an owner or administrator to review cross-decision patterns across the organization.',
    requires: 'Organization owner or administrator access; data is organization-scoped and RLS-protected.',
    next: 'Feed recurring patterns into new decision policies or targeted reviews.',
    details: {
      how: ['Aggregates are computed over organization decisions through authorized RPCs; no cross-organization data is reachable.'],
      connects: ['decision-insights', 'decision-policies'],
    },
    distinguishes: [
      { other: 'decision-insights', note: 'Insights is personal; Pattern Intelligence is the authorized organizational view.' },
    ],
  },
  'outcome-intelligence': {
    id: 'outcome-intelligence',
    what: 'Define expected results, record actual measurements and review whether decisions delivered their intended value.',
    why: 'A decision is not finished at authorization; its value is only known once outcomes are measured against commitments.',
    when: 'Use it after authorization to define what success looks like, then record actual results against it.',
    requires: 'An authorized decision with outcome commitments; measurements are recorded by permitted roles.',
    next: 'Overdue reviews and below-target results surface in Decision Assurance for follow-up.',
    details: {
      how: [
        'Commitments define expected results at decision time; measurements record what actually happened.',
        'Qualitative results go to human review rather than numeric scoring.',
      ],
      connects: ['decision-record', 'decision-assurance'],
    },
    distinguishes: [
      { other: 'decision-insights', note: 'Decision Intelligence supports deciding what to do; Outcome Intelligence measures what happened against intended results.' },
    ],
  },
  reports: {
    id: 'reports',
    what: 'Generate executive-ready documentation using existing authorized records.',
    why: 'Boards, auditors and regulators need consistent documents, not ad-hoc screenshots.',
    when: 'Use it for board briefs, audit packs, governance overviews and decision records.',
    requires: 'Only data you are authorized to see is included; some reports are owner/administrator-gated.',
    next: 'Choose the report matching your purpose — each entry explains what it contains and who it serves.',
    details: {
      how: ['Reports read the same RLS-protected records as the app; nothing is fabricated for the document.'],
      connects: ['decision-ledger', 'pattern-intelligence'],
    },
  },
  administration: {
    id: 'administration',
    what: 'Manage organization membership, access permissions and institutional settings.',
    why: 'Institutions need deliberate control of who belongs and what they may do.',
    when: 'Use it to add or remove members, assign roles and configure organization-wide requirements.',
    requires: 'Organization ownership or administration.',
    next: 'Membership and roles here determine eligibility across approvals, policies and authority grants.',
    details: {
      how: ['Role changes take effect immediately and are enforced server-side on every relevant request.'],
      connects: ['delegation-of-authority', 'decision-policies'],
    },
  },
} as const;

/** Short plain-English description shown beneath major page headings. */
export function guideFor(id: string): FeatureGuideContent | undefined {
  return FEATURE_GUIDES[id];
}
