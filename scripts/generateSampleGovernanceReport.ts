import { buildGovernanceReportPdf } from '../src/lib/governanceReport';
import { writeFileSync, mkdirSync } from 'node:fs';
import type { Dashboard, Pattern } from '../src/pages/GovernanceDashboardPage';

const dashboard: Dashboard = {
  generated_at: new Date().toISOString(),
  overview: { total_decisions: 12, human_decisions: 7, ai_decisions: 5, unspecified_origin: 1, other_origin: 0 },
  origins: [{ origin: 'human', total: 7 }, { origin: 'ai', total: 5 }],
  models: [{ provider: 'openai', model: 'gpt-4', total: 5 }],
  authorization: [{ status: 'owner_signoff', total: 9 }, { status: 'not_started', total: 3 }],
  organization_approvals: [{ status: 'approved', total: 4 }],
  operational_status: [{ status: 'active', total: 10 }],
  challenges: [{ status: 'open', total: 2 }],
  approval_requests: { total: 4, pending: 1, withdrawn: 1, superseded: 2, average_completed_review_hours: 5.5 },
  evidence: { total_claims: 30, verified: 18, not_verified: 8, pending: 3, other_or_unknown: 1, verification_rate: 60, expired_verified_claims: 2, supporting_files: 5, claims_with_linked_files: 4 },
  quality: { assessed_decisions: 10, average_health: 71, average_alignment: 66, average_financial_score: 60, average_operational_score: 74 },
  accountability: { owner_and_backup: 6, owner_only: 4, no_category_owner: 2 },
  financial_commitments: [{ currency: 'USD', total_amount: 120000, commitment_count: 3 }, { currency: 'EUR', total_amount: 45000, commitment_count: 2 }],
  registration_trends: [{ month: '2025-03', total: 7 }, { month: '2025-01', total: 2 }, { month: '2025-02', total: 3 }],
  health_trends: [{ month: '2025-02', average_health: 70, assessed_decisions: 3 }, { month: '2025-01', average_health: 62, assessed_decisions: 2 }, { month: '2025-03', average_health: 74, assessed_decisions: 5 }],
  audit_activity: [{ event_type: 'decision_created', total: 12 }, { event_type: 'evidence_added', total: 25 }],
};

const pattern: Pattern = {
  coverage: { total_decisions: 12, synthesized_decisions: 10, coverage_rate: 83.3, training_records: 40 },
  bias_fingerprint: [
    { bias_name: 'Optimism bias', prevalence: 30, decisions_affected: 3, occurrences: 5 },
    { bias_name: 'Anchoring', prevalence: 20, decisions_affected: 2, occurrences: 3 },
  ],
  decision_styles: [{ style: 'collaborative', total: 8 }],
  risk_intelligence: {
    total_signals: 9, decisions_with_risks: 6,
    severity_distribution: [{ severity: 'critical', total: 2 }, { severity: 'high', total: 3 }, { severity: 'medium', total: 3 }, { severity: 'low', total: 1 }],
    category_distribution: [{ category: 'market', total: 4, decisions_affected: 3 }, { category: 'financial', total: 5, decisions_affected: 4 }],
    risk_matrix: [{ category: 'market', severity: 'high', total: 2 }, { category: 'financial', severity: 'critical', total: 2 }, { category: 'financial', severity: 'high', total: 3 }],
  },
  agent_alignment: { average_alignment_score: 68, average_tension: 35, total_conflicts: 4, agent_pairs: [{ agent_a: 'devils_advocate', agent_b: 'execution_lead', conflicts: 2, average_tension: 40 }] },
  consensus_intelligence: { total_consensus_points: 15, average_confidence: 72, average_source_count: 3, high_confidence_points: 9, decisions_with_consensus: 8 },
  blind_spot_intelligence: { total_blind_spots: 5, decisions_with_blind_spots: 4, recurring_areas: [{ area: 'Regulatory', total: 3, decisions_affected: 3 }] },
  action_track_record: { total_actions: 20, completed: 14, not_completed: 6, overdue: 2, unassigned: 1, completion_rate: 70, outcomes_recorded: 10, succeeded: 8, failed: 1, reversed: 1, abandoned: 0, completed_without_outcome: 4, success_rate: 80 },
  decision_velocity: [{ velocity: 'moderate', total: 7 }, { velocity: 'fast', total: 3 }],
  confidence_trajectory: [{ trajectory: 'rising', total: 6 }, { trajectory: 'flat', total: 4 }],
  recurring_themes: [{ theme: 'Pricing pressure', decisions_affected: 3 }],
  internal_benchmarks: [{ category: 'growth', total_decisions: 5, assessed_decisions: 4, average_health: 70, average_alignment: 65, average_financial_score: 58, average_operational_score: 72 }],
  external_benchmarks: { enabled: false, reason: 'Disabled by policy' },
  recommendations: [{ code: 'R1', priority: 'high', title: 'Re-verify aging claims', description: 'Two claims are aging.', affected_count: 2 }],
  generated_at: new Date().toISOString(),
};

const { doc, filename } = buildGovernanceReportPdf('Sample Org', null, dashboard, pattern);
mkdirSync('.pdf-export/samples', { recursive: true });
const bytes = doc.output('arraybuffer') as ArrayBuffer;
writeFileSync(`.pdf-export/samples/${filename}`, Buffer.from(bytes));
console.log('written', filename, 'pages:', doc.getNumberOfPages(), 'bytes:', bytes.byteLength);
