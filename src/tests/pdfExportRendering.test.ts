import { describe, it, expect, vi } from 'vitest';
import {
  buildChatExportHtml,
  buildWarRoomExportHtml,
  buildBoardBriefExportHtml,
  buildDecisionTrailExportHtml,
  type WarRoomExport,
  type BoardBriefExport,
  type DecisionTrailExport,
} from '../lib/pdfExport';
import { buildGovernanceReportPdf } from '../lib/governanceReport';
import { jsPDF } from 'jspdf';
import type { Dashboard, Pattern } from '../pages/GovernanceDashboardPage';

// The supabase client touches window at module init; node test env has none.
vi.mock('../lib/supabase', () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: null }, error: null }) },
    from: () => ({ insert: () => Promise.resolve({ error: null }) }),
  },
}));

const baseWarRoom: WarRoomExport = {
  workspaceName: 'Test Workspace',
  topic: 'Market expansion',
  generatedAt: new Date().toISOString(),
  messageCount: 4,
  decisionHealthScore: 72,
  healthRationale: 'Solid alignment with open financial questions.',
  recommendation: 'Proceed with a staged rollout.',
  consensusPoints: [{ text: 'Pricing holds', confidence: 78, source_count: 3 }],
  conflictZones: [{ topic: 'Timeline', agent_a: 'risk_analyst', position_a: 'Slower', agent_b: 'execution_lead', position_b: 'Faster', tension_level: 55 }],
  openQuestions: [{ question: 'What is the churn risk?', urgency: 'high' }],
  riskSignals: [
    { signal: 'Competitor response', severity: 'high', category: 'Market' },
    { signal: 'Runway gap', severity: 'critical', category: 'Financial' },
    { signal: 'Hiring lag', severity: 'medium', category: 'People' },
  ],
  blindSpots: [{ area: 'Regulatory', description: 'No counsel review yet.' }],
  actionItems: [{ text: 'Draft rollout plan', priority: 'high', status: 'open', source: 'ai' }],
  financialMetrics: [{ metric: 'CAC', value: '$1,200', confidence: 'high', note: 'Trailing 3 months' }],
  operationalMetrics: [{ metric: 'Uptime', status: 'on-track', note: '99.9%' }],
  nonFinancialMetrics: [{ metric: 'NPS', signal: 'positive', note: 'Up 4 points' }],
  opportunitySignals: [{ title: 'EU pilot', description: 'Two inbound leads.', confidence: 'medium', source: 'market_analyst' }],
  cognitiveBiasFlags: [{ bias_name: 'Optimism bias', explanation: 'Timeline compression.', counter_question: 'What would double the timeline?' }],
  financialScore: 65,
  operationalScore: 70,
  alignmentScore: 80,
  decisionVelocity: 'moderate',
  confidenceTrajectory: 'rising',
};

const baseBoard: BoardBriefExport = {
  workspaceName: 'Test Workspace',
  topic: 'Market expansion',
  generatedAt: new Date().toISOString(),
  decisionHealthScore: 72,
  healthRationale: 'Solid alignment with open financial questions.',
  keyDecisions: [{ decision: 'Enter EU market', status: 'committed', rationale: 'Inbound demand.' }],
  financialScore: 65,
  operationalScore: 70,
  alignmentScore: 80,
  consensusPoints: [{ text: 'Pricing holds', confidence: 81 }],
  riskSignals: [
    { signal: 'Competitor response', severity: 'high' },
    { signal: 'Runway gap', severity: 'critical' },
  ],
  actionItems: [{ text: 'Draft rollout plan', priority: 'high', status: 'open' }],
  opportunitySignals: [{ title: 'EU pilot', description: 'Two inbound leads.', confidence: 'medium', source: 'market_analyst' }],
  synthesisRunNumber: 7,
};

const baseTrail: DecisionTrailExport = {
  workspaceName: 'Test Workspace',
  category: 'Growth',
  currentStatus: 'committed',
  generatedAt: new Date().toISOString(),
  openingQuestion: 'Should we enter the EU market?',
  finalDecision: { status: 'committed', actorName: 'Ada Owner', timestamp: new Date().toISOString() },
  rationale: 'Inbound demand and pricing clarity.',
  initialRecommendation: 'Enter via a pilot.',
  evidence: [
    { claim_code: 'E-1', agent_name: 'Market Analyst', statement: 'EU demand is rising.', claim_type: 'market', evidence_classification: 'verified_fact', verification_status: 'verified', confidence: 0.82, freshness: 'current', daysSinceVerified: 2 },
    { claim_code: 'E-2', agent_name: 'Risk Analyst', statement: 'Regulator may object.', claim_type: 'risk', evidence_classification: 'assumption', verification_status: 'pending', confidence: 0.41, freshness: 'aging', daysSinceVerified: 20 },
    { claim_code: 'E-3', agent_name: 'Financial Strategist', statement: 'Margins hold.', claim_type: 'financial', evidence_classification: 'reported_fact', verification_status: 'not_verified', confidence: 0.65, freshness: 'unverified', daysSinceVerified: 0 },
  ],
  humanInterventions: [{ description: 'Tightened rollout scope.', actorName: 'Ada Owner', created_at: new Date().toISOString() }],
  challenges: [{ statement: 'Margin claim is unverified.', challengerRole: "Devil's Advocate", targetClaimCode: 'E-3', created_at: new Date().toISOString(), resolved: false }],
  openRisks: ['Regulatory delay'],
  outcomes: [],
  events: [
    { event_type: 'decision_created', label: 'Decision created', created_at: new Date().toISOString(), detail: 'Workspace opened' },
    { event_type: 'evidence_added', label: 'Evidence added', created_at: new Date().toISOString(), detail: 'E-1 added' },
    { event_type: 'evidence_added', label: 'Evidence added', created_at: new Date().toISOString(), detail: 'E-2 added' },
    { event_type: 'status_changed', label: 'Status changed', created_at: new Date().toISOString(), detail: 'Committed' },
  ],
  evidenceVersions: [],
  snapshots: [],
  actorNames: {},
};

const baseDashboard: Dashboard = {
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
  financial_commitments: [
    { currency: 'USD', total_amount: 120000, commitment_count: 3 },
    { currency: 'EUR', total_amount: 45000, commitment_count: 2 },
  ],
  registration_trends: [
    { month: '2025-01', total: 2 }, { month: '2025-02', total: 3 }, { month: '2025-03', total: 7 },
  ],
  health_trends: [
    { month: '2025-01', average_health: 62, assessed_decisions: 2 },
    { month: '2025-02', average_health: 70, assessed_decisions: 3 },
    { month: '2025-03', average_health: 74, assessed_decisions: 5 },
  ],
  audit_activity: [{ event_type: 'decision_created', total: 12 }, { event_type: 'evidence_added', total: 25 }],
};

const basePattern: Pattern = {
  coverage: { total_decisions: 12, synthesized_decisions: 10, coverage_rate: 83.3, training_records: 40 },
  bias_fingerprint: [{ bias_name: 'Optimism bias', prevalence: 30, decisions_affected: 3, occurrences: 5 }],
  decision_styles: [{ style: 'collaborative', total: 8 }],
  risk_intelligence: {
    total_signals: 9, decisions_with_risks: 6,
    severity_distribution: [{ severity: 'critical', total: 2 }, { severity: 'high', total: 3 }, { severity: 'medium', total: 3 }, { severity: 'low', total: 1 }],
    category_distribution: [{ category: 'market', total: 4, decisions_affected: 3 }, { category: 'financial', total: 5, decisions_affected: 4 }],
    risk_matrix: [{ category: 'market', severity: 'high', total: 2 }, { category: 'financial', severity: 'critical', total: 2 }, { category: 'financial', severity: 'high', total: 3 }, { category: 'market', severity: 'medium', total: 2 }],
  },
  agent_alignment: {
    average_alignment_score: 68, average_tension: 35, total_conflicts: 4,
    agent_pairs: [{ agent_a: 'devils_advocate', agent_b: 'execution_lead', conflicts: 2, average_tension: 40 }],
  },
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

describe('buildWarRoomExportHtml — chart rendering', () => {
  it('renders severity and category distribution charts with colour semantics preserved', () => {
    const html = buildWarRoomExportHtml(baseWarRoom);
    expect(html).toContain('Risk Exposure by Severity &amp; Category');
    expect(html).toContain('#dc2626'); // critical severity colour
    expect(html).toContain('#ef4444'); // Financial category colour
    expect(html).toContain('Severity &times; Category Matrix');
    // Donut centre total equals the number of risk signals
    expect(html).toContain('>3</text>');
  });

  it('omits the risk section entirely when there are no risk signals', () => {
    const html = buildWarRoomExportHtml({ ...baseWarRoom, riskSignals: [] });
    expect(html).not.toContain('Severity &times; Category Matrix');
    expect(html).not.toContain('Risk Exposure by Severity');
    // Rest of the report remains intact
    expect(html).toContain('Team Consensus');
  });
});

describe('buildBoardBriefExportHtml — chart rendering', () => {
  it('renders the risk severity donut inside the Key Risks section', () => {
    const html = buildBoardBriefExportHtml(baseBoard);
    const risksIdx = html.indexOf('Key Risks');
    expect(risksIdx).toBeGreaterThan(-1);
    expect(html).toContain('>2</text>'); // donut centre total
    expect(html).toContain('#dc2626');
    expect(html).toContain('#f59e0b');
    // Donut appears within the Key Risks section, before the risk rows
    expect(html.indexOf('>2</text>')).toBeGreaterThan(risksIdx);
  });
});

describe('buildDecisionTrailExportHtml — visual overview', () => {
  it('renders the evidence classification donut, verification bars and confidence bar', () => {
    const html = buildDecisionTrailExportHtml(baseTrail);
    expect(html).toContain('claims'); // donut centre label
    expect(html).toContain('Avg. confidence');
    expect(html).toContain('Human Verified');
    expect(html).toContain('#16a34a'); // verified fact colour
    expect(html).toContain('#d97706'); // assumption colour
  });

  it('keeps all numbered text sections intact alongside the charts', () => {
    const html = buildDecisionTrailExportHtml(baseTrail);
    for (const h of ['1. Decision Under Consideration', '5. Supporting Evidence', '10. Full Chronological Audit Trail']) {
      expect(html).toContain(h);
    }
    // Sections with no data stay hidden rather than rendering empty charts
    expect(html).not.toContain('12. Decision Snapshots');
  });

  it('renders the event-type distribution chart from recorded events', () => {
    const html = buildDecisionTrailExportHtml(baseTrail);
    expect(html).toContain('Evidence Added');
    expect(html).toContain('Status Changed');
  });

  it('omits charts and stays readable with zero evidence and zero events', () => {
    const html = buildDecisionTrailExportHtml({ ...baseTrail, evidence: [], events: [] });
    expect(html).toContain('No evidence recorded.');
    expect(html).toContain('No events recorded.');
    expect(html).not.toContain('Avg. confidence');
  });
});

describe('buildGovernanceReportPdf — jsPDF document', () => {
  const rawText = (buffer: ArrayBuffer) => new TextDecoder('latin1').decode(buffer)
    .replace(/\\/g, ''); // strip PDF escapes so plain words match

  it('produces a valid multi-page PDF document with the expected filename', () => {
    const { doc, filename } = buildGovernanceReportPdf('Test Org', null, baseDashboard, basePattern);
    expect(filename).toMatch(/^Poddle-Governance-Test-Org-\d{4}-\d{2}-\d{2}\.pdf$/);
    expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(2); // charts push content past one page
    const header = new TextDecoder('latin1').decode(doc.output('arraybuffer') as ArrayBuffer).slice(0, 5);
    expect(header).toBe('%PDF-');
  });

  const pageText = (doc: jsPDF) => rawText(doc.output('arraybuffer') as ArrayBuffer);

  it('renders all chart types without throwing on sparse data', () => {
    const sparseDashboard: Dashboard = {
      ...baseDashboard,
      registration_trends: [],
      health_trends: [{ month: '2025-01', average_health: null, assessed_decisions: 0 }],
      financial_commitments: [],
      audit_activity: [],
      origins: [],
    };
    const sparsePattern: Pattern = {
      ...basePattern,
      risk_intelligence: {
        ...basePattern.risk_intelligence,
        severity_distribution: [], category_distribution: [], risk_matrix: [],
      },
      decision_velocity: [], confidence_trajectory: [],
    };
    expect(() => buildGovernanceReportPdf('Sparse Org', null, sparseDashboard, sparsePattern)).not.toThrow();
  });

  it('keeps currency rows separate (never combined)', () => {
    const { doc } = buildGovernanceReportPdf('Test Org', null, baseDashboard, basePattern);
    const allText = pageText(doc);
    expect(allText).toContain('USD');
    expect(allText).toContain('EUR');
    expect(allText).toContain('Currencies are never combined');
  });

  it('renders the trend charts, radar and severity distribution', () => {
    const { doc } = buildGovernanceReportPdf('Test Org', null, baseDashboard, basePattern);
    const allText = pageText(doc);
    expect(allText).toContain('Registrations per month (UTC)');
    expect(allText).toContain('Average decision health per month');
    expect(allText).toContain('Decision quality radar');
    expect(allText).toContain('Risk severity distribution');
  });
});

describe('buildChatExportHtml — transcript rendering preserved', () => {
  it('still renders the transcript and analytics charts', () => {
    const html = buildChatExportHtml(
      [{ role: 'assistant', content: 'Analysis complete.', agent_name: 'Risk Analyst', agent_role: 'risk_analyst', created_at: new Date().toISOString(), chart_data: null, figures: null }],
      'Test Workspace',
      'Market expansion',
    );
    expect(html).toContain('Discussion Transcript');
    expect(html).toContain('Analysis complete.');
  });
});
