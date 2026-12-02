export const capabilities=[
  {
    "name": "Decision ownership",
    "source": "https://poddleme.com/decision-governance",
    "description": "Assign domain owners and backup owners by decision category; ownership is distinct from approval authority.",
    "availability": "implemented_in_source"
  },
  {
    "name": "Evidence verification",
    "source": "https://poddleme.com/evidence-verification",
    "description": "Link supporting files to individual claims, record verification status and retain evidence revisions. Attaching evidence does not verify its factual accuracy.",
    "availability": "implemented_in_source"
  },
  {
    "name": "Human authorization",
    "source": "https://poddleme.com/human-authorization",
    "description": "Submit decision records for designated human review, track approval cycles, and record approval or rejection. Eligibility and configured governance requirements determine authorization.",
    "availability": "implemented_in_source"
  },
  {
    "name": "Auditable decision records",
    "source": "https://poddleme.com/decision-trail",
    "description": "Review decision events, evidence revisions, decision versions and approval history. Auditability does not itself establish compliance.",
    "availability": "implemented_in_source"
  },
  {
    "name": "Decision assurance",
    "source": "https://poddleme.com/decision-assurance",
    "description": "Distinguish outstanding prerequisites, pending authorization, authorization blockers, overdue obligations, confirmed governance exceptions and unavailable evaluation.",
    "availability": "implemented_in_source"
  },
  {
    "name": "Decision exposure",
    "source": "https://poddleme.com/finance-decisions",
    "description": "Group recorded financial commitments by currency and separate pending, authorized and rejected commitments. Review largest pending commitments and recorded outcome measurements; missing amounts are not estimated.",
    "availability": "implemented_in_source"
  },
  {
    "name": "Delegation of Authority",
    "source": "https://poddleme.com/delegation-of-authority",
    "description": "Institutional authority grant functionality is developed but not enabled in the current release configuration. It is designed to evaluate decision categories, financial ceilings, currency and validity periods; production enforcement is not confirmed.",
    "availability": "not_enabled_in_release_configuration"
  }
];
