export const pages = [
  {
    "slug": "decision-governance",
    "title": "Enterprise decision governance",
    "description": "Establish accountability before consequential business decisions are authorized.",
    "intro": "Decision governance defines who may make a decision, what evidence is required and how authorization is recorded. It connects deliberation to organizational policy rather than treating an AI recommendation as permission to act.",
    "sections": [
      [
        "Define the decision",
        "Record the proposal, alternatives, assumptions and intended outcomes before review."
      ],
      [
        "Apply governance controls",
        "Assign ownership and approval responsibilities; evaluate applicable requirements before authorization."
      ],
      [
        "Preserve accountability",
        "Retain the decision record and approval history for subsequent review."
      ],
      [
        "Decision ownership in Poddle",
        "Assign domain owners and backup owners by decision category; ownership is distinct from approval authority."
      ]
    ],
    "example": "A proposed supplier contract can be reviewed against evidence, ownership and approval requirements before the organization commits.",
    "q": "How does decision governance differ from decision intelligence?",
    "a": "Decision intelligence helps evaluate options; governance establishes who can authorize a decision and what must be documented."
  },
  {
    "slug": "ai-accountability",
    "title": "Enterprise AI accountability",
    "description": "Connect AI-assisted recommendations to accountable human decisions.",
    "intro": "AI accountability requires organizations to distinguish generated analysis from authorized business commitments. Poddle supports a decision-level record of evidence, deliberation and human review.",
    "sections": [
      [
        "Separate advice from authority",
        "Use AI agents to surface perspectives without treating their outputs as approvals."
      ],
      [
        "Document the rationale",
        "Capture assumptions, evidence and competing viewpoints in a decision record."
      ],
      [
        "Identify accountable people",
        "Assign decision ownership and route decisions through human approval workflows."
      ]
    ],
    "example": "A team evaluating an AI-generated expansion recommendation can document its rationale and seek authorization before committing resources.",
    "q": "Does Poddle replace AI model governance?",
    "a": "No. Decision governance complements model evaluation, monitoring and other AI governance controls; it does not replace them."
  },
  {
    "slug": "decision-intelligence",
    "title": "AI decision intelligence",
    "description": "Pressure-test consequential decisions with multiple analytical perspectives.",
    "intro": "Decision intelligence brings structured analysis to uncertain business choices. Poddle's multi-agent War Room helps teams examine competing perspectives before a human makes or authorizes a decision.",
    "sections": [
      [
        "Frame the question",
        "Define the decision and relevant constraints."
      ],
      [
        "Challenge assumptions",
        "Consider risk, financial, market, execution and other specialist perspectives."
      ],
      [
        "Connect analysis to review",
        "Preserve relevant findings as part of the decision record and review process."
      ]
    ],
    "example": "A leadership team evaluating a market entry can compare assumptions and downside scenarios before seeking approval.",
    "q": "Do AI agents make the final decision?",
    "a": "No. AI-assisted analysis supports human judgment; authorization remains a human governance responsibility."
  },
  {
    "slug": "decision-trail",
    "title": "Auditable decision trails",
    "description": "Understand how a decision evolved, who reviewed it and what was recorded.",
    "intro": "A decision trail is a chronological record of decision-related events. It supports retrospective review by connecting the decision to its recorded evidence, versions and approval history.",
    "sections": [
      [
        "Record changes",
        "Maintain a timeline of relevant decision events."
      ],
      [
        "Review authorization history",
        "Inspect recorded submissions and approvals alongside the decision record."
      ],
      [
        "Revisit the rationale",
        "Use decision versions and replay to understand how information changed."
      ],
      [
        "Auditable decision records in Poddle",
        "Review decision events, evidence revisions, decision versions and approval history. Auditability does not itself establish compliance."
      ]
    ],
    "example": "When a commercial commitment is questioned later, reviewers can consult the recorded decision history instead of reconstructing it from scattered messages.",
    "q": "Is a decision trail the same as a compliance certification?",
    "a": "No. A decision trail supports auditability but does not by itself establish regulatory compliance."
  },
  {
    "slug": "decision-assurance",
    "title": "Enterprise decision assurance",
    "description": "Identify unresolved governance requirements before authorization.",
    "intro": "Decision assurance makes outstanding prerequisites, authorization blockers and other governance exceptions visible to reviewers. It helps teams distinguish unresolved requirements from completed review.",
    "sections": [
      [
        "Surface prerequisites",
        "Identify outstanding requirements associated with the decision."
      ],
      [
        "Review blockers",
        "Distinguish pending authorization from confirmed exceptions or unavailable evaluation."
      ],
      [
        "Follow obligations",
        "Review overdue obligations and unresolved items as part of governance oversight."
      ],
      [
        "Decision assurance in Poddle",
        "Distinguish outstanding prerequisites, pending authorization, authorization blockers, overdue obligations, confirmed governance exceptions and unavailable evaluation."
      ]
    ],
    "example": "A proposed investment may have outstanding evidence or authorization requirements that need resolution before approval.",
    "q": "Does assurance guarantee a good outcome?",
    "a": "No. It helps assess governance readiness; business outcomes remain uncertain."
  },
  {
    "slug": "delegation-of-authority",
    "title": "Delegation of authority",
    "description": "Align decision authorization with assigned organizational authority.",
    "intro": "Delegation of authority defines the scope within which a person may authorize a decision. Poddle has developed configurable institutional authority grants; this capability is not enabled in the current release configuration.",
    "sections": [
      [
        "Define authority",
        "The developed grant model includes decision categories, financial ceilings, currencies and validity periods."
      ],
      [
        "Availability",
        "Institutional authority enforcement is not enabled in the current release configuration. Confirm availability before relying on it."
      ]
    ],
    "example": "An illustrative future enabled workflow could evaluate a capital expenditure against a configured authority grant.",
    "q": "Does the platform define our authority policy?",
    "a": "No. Organizations define their own authority rules and remain responsible for their appropriateness."
  },
  {
    "slug": "evidence-verification",
    "title": "Decision evidence management",
    "description": "Connect consequential decisions to supporting evidence.",
    "intro": "Evidence management helps reviewers distinguish documented support from unsupported assertions. Poddle connects evidence records and attachments to decisions so reviewers can examine the basis for a proposal.",
    "sections": [
      [
        "Identify evidence",
        "Record the material supporting a decision and relevant assumptions."
      ],
      [
        "Review supporting material",
        "Examine attachments and evidence references during review."
      ],
      [
        "Preserve context",
        "Keep evidence associated with the decision record and its versions."
      ],
      [
        "Evidence verification in Poddle",
        "Link supporting files to individual claims, record verification status and retain evidence revisions. Attaching evidence does not verify its factual accuracy."
      ]
    ],
    "example": "A procurement review can reference supplier assessments and commercial documentation alongside the proposed commitment.",
    "q": "Does evidence verification guarantee factual accuracy?",
    "a": "No. Evidence records support traceability and review; reviewers must assess accuracy and sufficiency."
  },
  {
    "slug": "human-authorization",
    "title": "Human authorization of AI-assisted decisions",
    "description": "Keep approval authority with accountable people.",
    "intro": "Human authorization separates AI-generated analysis from an organization's permission to commit resources or take action. Poddle supports decision ownership and approval workflows that make this distinction explicit.",
    "sections": [
      [
        "Assign ownership",
        "Identify the accountable decision owner and relevant reviewers."
      ],
      [
        "Submit for review",
        "Present the decision record and supporting evidence to authorized approvers."
      ],
      [
        "Record the outcome",
        "Capture approval or rejection in the decision history."
      ],
      [
        "Human authorization in Poddle",
        "Submit decision records for designated human review, track approval cycles, and record approval or rejection. Eligibility and configured governance requirements determine authorization."
      ]
    ],
    "example": "An AI-assisted vendor recommendation can be reviewed by designated approvers before the organization authorizes a commitment.",
    "q": "Can an AI agent approve a decision on behalf of a person?",
    "a": "The described workflow uses designated human approvers; AI analysis is not a substitute for their authorization."
  },
  {
    "slug": "enterprise",
    "title": "Poddle Enterprise",
    "description": "Decision governance infrastructure for organizations.",
    "intro": "Poddle Enterprise connects AI-assisted deliberation, decision records, evidence, human authorization and governance oversight in an organization-licensed platform.",
    "sections": [
      [
        "Support consequential decisions",
        "Use structured deliberation and specialist AI perspectives to evaluate business choices."
      ],
      [
        "Establish governance",
        "Configure ownership, approval workflows and organizational controls."
      ],
      [
        "Maintain institutional records",
        "Review decision trails, evidence and governance reports across authorized workspaces."
      ],
      [
        "Decision assurance and exposure",
        "Distinguish outstanding prerequisites, pending authorization, authorization blockers, overdue obligations, confirmed governance exceptions and unavailable evaluation. Group recorded financial commitments by currency and separate pending, authorized and rejected commitments. Review largest pending commitments and recorded outcome measurements; missing amounts are not estimated."
      ],
      [
        "Institutional authority availability",
        "Institutional authority grant functionality is developed but not enabled in the current release configuration. It is designed to evaluate decision categories, financial ceilings, currency and validity periods; production enforcement is not confirmed."
      ]
    ],
    "example": "Enterprise teams can evaluate a pilot around a defined decision workflow and assess fit against their governance and security requirements.",
    "q": "How is Poddle Enterprise licensed?",
    "a": "Poddle is licensed per organization under an enterprise agreement. Contact sales for a tailored quote and demonstration."
  },
  {
    "slug": "risk-compliance",
    "title": "Decision governance for risk and compliance teams",
    "description": "Review evidence, authorization requirements and governance exceptions before material commitments.",
    "intro": "Risk teams need to understand the basis and authority of a proposed business action, not merely whether a workflow was completed.",
    "sections": [
      [
        "Review readiness",
        "Inspect outstanding prerequisites and distinguish unavailable evaluation from confirmed exceptions."
      ],
      [
        "Preserve evidence",
        "Connect supporting documents and decision versions to review records."
      ],
      [
        "Monitor exceptions",
        "Use decision assurance and governance reports to identify unresolved requirements."
      ]
    ],
    "example": "A risk reviewer examines a proposed outsourcing commitment and escalates missing evidence before authorization.",
    "q": "Does this replace a GRC platform?",
    "a": "No. Poddle supports decision-level governance alongside existing risk and compliance systems."
  },
  {
    "slug": "ai-transformation",
    "title": "Decision accountability for AI transformation leaders",
    "description": "Establish human ownership and authorization for consequential AI-assisted business decisions.",
    "intro": "AI adoption creates a need to separate generated advice from permission to act.",
    "sections": [
      [
        "Define accountability",
        "Assign a human owner to the business proposal."
      ],
      [
        "Challenge recommendations",
        "Use specialist AI perspectives to explore assumptions and alternatives."
      ],
      [
        "Record authorization",
        "Submit a specific proposal for human review and retain the outcome."
      ]
    ],
    "example": "An AI transformation team evaluates a proposed automation initiative and records its assumptions, risks and approval.",
    "q": "Does Poddle monitor AI models?",
    "a": "The described capabilities focus on decision governance, not model monitoring."
  },
  {
    "slug": "finance-decisions",
    "title": "Decision governance for finance and capital allocation",
    "description": "Review financial commitments, delegated authority and decision exposure.",
    "intro": "Finance leaders need visibility into proposed commitments and the authority under which they are approved.",
    "sections": [
      [
        "Record commitments",
        "Capture proposed amounts and supporting business cases."
      ],
      [
        "Review authority",
        "Institutional authority grant checks are developed but not enabled in the current release configuration."
      ],
      [
        "Review exposure",
        "Inspect recorded commitments grouped by currency and authorization status."
      ],
      [
        "Decision exposure in Poddle",
        "Group recorded financial commitments by currency and separate pending, authorized and rejected commitments. Review largest pending commitments and recorded outcome measurements; missing amounts are not estimated."
      ]
    ],
    "example": "A finance team reviews a proposed capital investment against its authority policy and supporting evidence.",
    "q": "Does Poddle execute payments?",
    "a": "No. These workflows support review and authorization records rather than payment execution."
  },
  {
    "slug": "procurement-decisions",
    "title": "Decision governance for enterprise procurement",
    "description": "Connect supplier selection and commercial commitments to evidence and human authorization.",
    "intro": "Procurement decisions can involve competing supplier assessments, contractual risks and delegated authority.",
    "sections": [
      [
        "Compare alternatives",
        "Document supplier options and relevant tradeoffs."
      ],
      [
        "Connect evidence",
        "Attach supporting commercial and assessment documents."
      ],
      [
        "Review commitments",
        "Submit the proposed commitment for authorized review and retain the decision trail."
      ]
    ],
    "example": "A sourcing team documents supplier evaluations before seeking approval for a multi-year agreement.",
    "q": "Does Poddle replace procurement software?",
    "a": "No. It supports the governance of consequential procurement decisions alongside sourcing and purchasing systems."
  },
  {
    "slug": "executive-decisions",
    "title": "Strategic decision governance for executive teams",
    "description": "Pressure-test strategic proposals and retain accountable executive decision records.",
    "intro": "Leadership teams must balance uncertainty, competing priorities and the consequences of major commitments.",
    "sections": [
      [
        "Explore alternatives",
        "Use structured multi-agent deliberation to challenge assumptions."
      ],
      [
        "Clarify responsibility",
        "Identify the decision owner and required approvers."
      ],
      [
        "Communicate rationale",
        "Prepare executive decision briefs and retain decision history for later review."
      ]
    ],
    "example": "An executive team evaluates a market expansion proposal, records its rationale and seeks appropriate authorization.",
    "q": "Does Poddle guarantee better outcomes?",
    "a": "No. It supports structured deliberation and accountability; outcomes remain uncertain."
  }
];
