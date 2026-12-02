export const articles = [
  {
    "slug": "knowledge/what-is-decision-governance",
    "title": "What is enterprise decision governance?",
    "description": "Decision governance is the system of rules, responsibilities and records that determines how consequential decisions are reviewed, authorized and revisited.",
    "related": "decision-governance",
    "sections": [
      [
        "Define decision rights",
        "Identify the accountable owner, permitted approvers and the scope of their authority. Separate the person proposing a commitment from the person authorized to approve it where policy requires."
      ],
      [
        "Establish evidence requirements",
        "Specify which assumptions, alternatives, financial estimates and supporting documents must be available before review. Record missing evidence explicitly rather than treating silence as confirmation."
      ],
      [
        "Preserve the authorization record",
        "Bind approvals to the version reviewed. Record changes and require renewed review when material assumptions change."
      ],
      [
        "Measure the process",
        "Track overdue reviews, unresolved requirements and exceptions. Review outcomes separately from whether the decision followed policy."
      ]
    ]
  },
  {
    "slug": "knowledge/ai-governance-vs-decision-governance",
    "title": "AI governance vs. decision governance",
    "description": "AI governance manages the risks and lifecycle of AI systems; decision governance manages the authority, evidence and accountability of consequential decisions, including AI-assisted ones.",
    "related": "ai-accountability",
    "sections": [
      [
        "Different objects of control",
        "Model evaluation, data quality and deployment monitoring concern the AI system. Decision ownership, evidence and approval concern a particular business commitment."
      ],
      [
        "Where they intersect",
        "An AI recommendation can be produced by an approved model and still lack sufficient evidence or authorization for a business action."
      ],
      [
        "A practical example",
        "For a supplier selection, assess the model's suitability separately from the supplier evidence, commercial terms and approval authority."
      ],
      [
        "Use both layers",
        "Map model-level controls to the AI inventory and decision-level controls to the business process. Neither replaces legal, security or regulatory review."
      ]
    ]
  },
  {
    "slug": "knowledge/enterprise-ai-accountability",
    "title": "How to establish enterprise AI accountability",
    "description": "Enterprise AI accountability connects AI-assisted analysis to identifiable human responsibility, evidence and authorization.",
    "related": "ai-accountability",
    "sections": [
      [
        "Separate recommendation and commitment",
        "Label generated analysis as advisory. Define which actions require human approval and prevent recommendations from being treated as authorization."
      ],
      [
        "Assign accountable owners",
        "Specify who owns the decision and who may authorize it. Document escalation paths for missing or conflicting authority."
      ],
      [
        "Retain evidence and versions",
        "Keep relevant inputs, assumptions, competing views and the reviewed decision version. Distinguish verified facts from generated interpretations."
      ],
      [
        "Review exceptions and outcomes",
        "Track unresolved requirements, rejected proposals and subsequent outcomes. Use lessons to improve policy without assuming that a favorable outcome proves a sound process."
      ]
    ]
  },
  {
    "slug": "knowledge/decision-audit-trails",
    "title": "Decision audit trails: a practical guide",
    "description": "A decision audit trail records relevant events, evidence, versions and approvals so reviewers can understand how a decision was reached.",
    "related": "decision-trail",
    "sections": [
      [
        "Capture meaningful events",
        "Record proposal creation, evidence changes, submissions, approvals and rejections with their actor and time."
      ],
      [
        "Bind review to a version",
        "A later edit should not silently inherit approval of a different proposal. Preserve the reviewed version and record subsequent changes."
      ],
      [
        "Distinguish event provenance",
        "Separate authoritative server-recorded events from client telemetry and AI-generated commentary. Restrict changes to authoritative records."
      ],
      [
        "Plan retention and access",
        "Set retention according to organizational policy and applicable law. Restrict access to sensitive evidence and review audit completeness periodically."
      ]
    ]
  },
  {
    "slug": "knowledge/delegation-of-authority-guide",
    "title": "Delegation of authority in AI-enabled enterprises",
    "description": "Delegation of authority specifies who may authorize a decision within defined limits, categories and validity periods.",
    "related": "delegation-of-authority",
    "sections": [
      [
        "Define the scope",
        "Specify decision categories, financial ceilings, currency, effective dates and the person or role receiving authority."
      ],
      [
        "Evaluate at authorization",
        "Check the actual proposed commitment against applicable authority. Do not assume that access to a workspace confers financial approval rights."
      ],
      [
        "Handle exceptions",
        "Escalate commitments beyond a delegated limit to the appropriate authority. Record revocations and expiry rather than silently accepting outdated grants."
      ],
      [
        "Review changes",
        "Re-evaluate authority when a proposal changes or an approval is finalized. Keep the decision version and authorization evidence together."
      ]
    ]
  },
  {
    "slug": "knowledge/human-authorization-of-ai-decisions",
    "title": "How human authorization of AI-assisted decisions works",
    "description": "Human authorization is an explicit decision by an appropriately empowered person to permit a proposed business action after reviewing relevant evidence.",
    "related": "human-authorization",
    "sections": [
      [
        "Make review meaningful",
        "Provide the proposal, alternatives, uncertainties and relevant evidence in a form the reviewer can assess."
      ],
      [
        "Define approval conditions",
        "Set thresholds and prerequisites based on business risk. Distinguish approval to proceed from acknowledgement of an AI recommendation."
      ],
      [
        "Support rejection and escalation",
        "Allow reviewers to reject, request clarification or escalate a proposal. Avoid designing review as an automatic confirmation step."
      ],
      [
        "Record what was authorized",
        "Preserve the version, reviewer, scope and outcome of the review. Reopen review when material changes invalidate the original authorization."
      ]
    ]
  },
  {
    "slug": "knowledge/decision-governance-framework",
    "title": "How to implement a decision governance framework",
    "description": "A decision governance framework translates organizational policy into repeatable decision ownership, evidence, review and authorization practices.",
    "related": "decision-assurance",
    "sections": [
      [
        "Start with consequential decisions",
        "Inventory decisions involving material financial commitments, operational risk or strategic change. Prioritize a small number of repeatable workflows."
      ],
      [
        "Define policy and ownership",
        "For each category, specify owners, authority, required evidence and escalation rules. Agree on who maintains those rules."
      ],
      [
        "Pilot and evaluate",
        "Test the workflow on realistic cases, including missing evidence, expired authority and rejected proposals. Measure review time and unresolved requirements."
      ],
      [
        "Expand with oversight",
        "Review exceptions and outcomes with accountable leaders. Extend the framework only when the pilot demonstrates that controls are understandable and usable."
      ]
    ]
  }
];
