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
      ],
      [
        "A decision record template",
        "Capture the decision question, business objective, options, constraints, assumptions, evidence references, accountable owner, proposed commitment, required approvers, reviewed version and follow-up date. A record should make it possible for someone outside the original meeting to understand the reasoning."
      ],
      [
        "Example: a supplier commitment",
        "A procurement team proposes a multi-year supplier agreement. Finance challenges the cost assumptions, legal reviews contractual exposure and the authorized executive reviews the final proposal. If the contract value changes after approval, the team checks whether a new authorization is required."
      ],
      [
        "Implementation checklist",
        "Select a decision category, define its owner and approval rules, specify minimum evidence, pilot the process with real cases and review exceptions monthly. Avoid applying the same approval burden to routine and material decisions."
      ],
      [
        "Common failure modes",
        "A meeting note is not necessarily an approval. A named owner is not necessarily an authorized approver. A complete record does not establish that its evidence is accurate. Treat these as separate checks."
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
      ],
      [
        "A two-layer control model",
        "At the system layer, maintain an inventory of AI applications, assess model suitability, monitor performance and manage security. At the decision layer, identify the business commitment, review its evidence, establish authority and retain the authorization record."
      ],
      [
        "Example: AI-assisted credit policy",
        "An approved analytical tool may suggest a change to lending criteria. The model owner evaluates performance and limitations, while business, legal and risk stakeholders assess the proposed policy change and its consequences. Applicable legal obligations require separate assessment."
      ],
      [
        "Mapping controls to existing frameworks",
        "NIST AI RMF provides a voluntary framework for managing AI risk. ISO/IEC 42001 addresses AI management systems. Organizations can use decision-level controls alongside these approaches; neither framework is evidence that a specific product is certified."
      ],
      [
        "Questions for leadership",
        "Which AI outputs can influence material commitments? Who owns the underlying decision? What evidence is retained? Can a reviewer reject or escalate the proposal? How are changes after authorization handled?"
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
      ],
      [
        "A responsibility matrix",
        "Assign a business decision owner, a reviewer responsible for evidence quality, an authorized approver and a control owner responsible for maintaining the policy. One person may hold multiple roles where policy permits; separation should reflect the risk."
      ],
      [
        "Example: capital expenditure",
        "An AI assistant compares investment options and highlights an attractive return. The project owner verifies assumptions with finance, records alternative scenarios and submits a specific funding proposal. The authorized approver evaluates the commitment rather than merely endorsing the AI output."
      ],
      [
        "Useful accountability indicators",
        "Measure the share of material decisions with named owners, documented evidence, valid authorization and unresolved exceptions. Track review latency and changes after approval. Avoid using the number of AI-generated recommendations as a proxy for accountability."
      ],
      [
        "Boundaries and limitations",
        "Human approval is not proof of correctness or legal compliance. Reviewers need sufficient expertise, time, information and authority. The organization remains responsible for designing and testing its controls."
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
      ],
      [
        "Minimum event structure",
        "A useful event includes a decision identifier, event type, actor or service identity, timestamp, relevant version, source and outcome. Sensitive payloads should be referenced rather than copied unnecessarily into logs."
      ],
      [
        "Example: changed investment proposal",
        "A committee approves a proposal based on one cost estimate. A revised estimate changes the commitment. The trail should distinguish the original approval, subsequent revision and any new authorization rather than presenting them as one event."
      ],
      [
        "Auditability versus immutability",
        "Auditability is the ability to reconstruct relevant history. Tamper resistance requires additional technical and administrative controls. An append-only application interface alone does not establish that privileged infrastructure administrators cannot alter data."
      ],
      [
        "Testing the trail",
        "Sample decisions and reconstruct their sequence from proposal to authorization. Check actor attribution, version consistency, missing events and access restrictions. Document gaps and corrective actions."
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
      ],
      [
        "Example authority matrix",
        "An illustrative policy may permit a department manager to approve purchases up to EUR 10,000 and require a finance director above that threshold. Actual limits, aggregation rules and exceptions must be defined by the organization."
      ],
      [
        "Avoid threshold ambiguity",
        "Define whether ceilings include tax, recurring commitments and related purchases. Specify how foreign currency amounts are evaluated. Do not silently combine unrelated grants or split a commitment to bypass a limit."
      ],
      [
        "Temporary and revoked authority",
        "Record effective dates, expiry, revocation and any permitted substitute. Recheck authority when the decision is authorized, not only when the workflow starts."
      ],
      [
        "Governance review",
        "Periodically reconcile authority grants against organizational roles and policy. Test expired grants, excessive commitments and conflicting scopes. Escalate ambiguous cases rather than guessing which grant applies."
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
      ],
      [
        "Designing a meaningful review",
        "Present a clear proposal, evidence provenance, known uncertainties and alternative courses of action. Reviewers should be able to ask questions, reject the proposal and identify the consequences of approval."
      ],
      [
        "Example: operational change",
        "An AI tool recommends a change to a supplier delivery schedule. The operations owner checks capacity, contractual obligations and customer impact before an empowered manager authorizes the revised plan."
      ],
      [
        "Avoid automation bias",
        "Do not present generated recommendations as settled facts. Make contrary evidence visible and avoid interface defaults that encourage approval without examination."
      ],
      [
        "Review quality indicators",
        "Track unresolved evidence, escalations, rejections and material changes after approval. Review a sample of completed decisions to determine whether oversight was meaningful rather than merely recorded."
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
      ],
      [
        "A 90-day illustrative rollout",
        "During the first month, inventory material decisions and agree on owners and policy. During the second, pilot one or two categories and test exception scenarios. During the third, assess results, refine the controls and decide whether to expand."
      ],
      [
        "Operating model",
        "Business owners define the decision process; risk and compliance teams advise on controls; technology teams implement the workflow; authorized leaders approve commitments. Assign a policy owner to maintain rules as the organization changes."
      ],
      [
        "A minimum viable governance scorecard",
        "Track ownership coverage, evidence completeness, authorization exceptions, review cycle time and overdue obligations. Define denominators and distinguish unavailable evaluation from confirmed noncompliance."
      ],
      [
        "Continuous improvement",
        "Use retrospective reviews to identify recurring gaps in evidence or authority. Change policy deliberately, communicate revisions and retain the version that applied to each decision. Do not infer causation from a small number of favorable outcomes."
      ]
    ]
  },
  {
    "slug": "knowledge/decision-governance-software-buyers-guide",
    "title": "How to evaluate enterprise decision governance software",
    "description": "A buyer’s guide to evaluating decision records, evidence, human authorization and governance controls.",
    "related": "enterprise",
    "sections": [
      [
        "Start with the decision",
        "Identify the business commitments that require oversight, the people who own them and the policies that apply. Distinguish oversight of an AI system from authorization of a business action."
      ],
      [
        "Evaluate the record",
        "Ask vendors to demonstrate version history, evidence references, actor attribution and the ability to reconstruct a completed review."
      ],
      [
        "Test authorization controls",
        "Use a realistic example involving financial thresholds, expired authority and a changed proposal. Verify how exceptions are handled rather than relying on a feature checklist."
      ],
      [
        "Assess the operating model",
        "Consider integration needs, access control, data handling, retention and deployment requirements. Obtain evidence for security and compliance claims."
      ],
      [
        "Run a bounded pilot",
        "Choose one material decision category and measure review time, evidence completeness and authorization exceptions. Agree on acceptance criteria before implementation."
      ]
    ]
  },
  {
    "slug": "knowledge/decision-automation-vs-human-authorization",
    "title": "Decision automation versus human authorization",
    "description": "Understand when enterprise decisions can be automated and when accountable human authorization is appropriate.",
    "related": "human-authorization",
    "sections": [
      [
        "Separate the decision from execution",
        "An analytical recommendation, an authorization and an executed action are distinct events. Systems may support one or more of these stages."
      ],
      [
        "Set autonomy boundaries",
        "Routine actions may be suitable for automation within approved limits. Material commitments or uncertain cases may require explicit human judgment, depending on organizational policy and applicable law."
      ],
      [
        "Preserve context",
        "Record the proposal, relevant evidence and applicable rules so human reviewers can understand what they are being asked to authorize."
      ],
      [
        "Test exceptions",
        "Consider missing evidence, changing assumptions and expired authority. Define when automated processing must stop or escalate."
      ],
      [
        "Evaluate complementary tools",
        "Decision automation infrastructure and human-led decision governance can address different needs. Assess the actual workflow and integration requirements rather than assuming either replaces the other."
      ]
    ]
  }
];
