import { useState, useEffect, useRef } from 'react';
import {
  ArrowRight,
  CheckCircle,
  Lock,
  Brain,
  Shield,
  History,
  FileText,
  AlertTriangle,
  ChevronRight,
  ShieldCheck,
  TrendingUp,
  Building2,
  Scale,
  Briefcase,
  Network,
  Eye,
  MessageSquare,
  GitBranch,
  Camera,
  Target,
  UserCog,
  BarChart3,
  ClipboardList,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { DEMO_LINK_PROPS } from '../lib/demoBooking';

interface GuestHomeProps {
  onNavigate: (page: string) => void;
}

// ─── Brand tokens ────────────────────────────────────────────────────────────
const BLUE = '#2563eb';
const INK = '#0f172a';
const SLATE = '#475569';
const SLATE_MID = '#64748b';
const SLATE_LIGHT = '#94a3b8';
const BORDER = '#e2e8f0';
const BORDER_SOFT = '#f1f5f9';
const BG_ALT = '#f8fafc';
const WHITE = '#ffffff';
const MONO = 'ui-monospace, SFMono-Regular, Menlo, monospace';

// Product-accurate colors from the actual app
const C = {
  green: '#16a34a',
  greenBg: 'rgba(22,163,74,0.10)',
  amber: '#d97706',
  amberBg: 'rgba(217,119,6,0.10)',
  red: '#dc2626',
  redBg: 'rgba(220,38,38,0.10)',
  blue: '#2563eb',
  blueBg: 'rgba(37,99,235,0.10)',
  purple: '#7c3aed',
  purpleBg: 'rgba(124,58,237,0.10)',
  cyan: '#0891b2',
  cyanBg: 'rgba(8,145,178,0.10)',
  slate: '#64748b',
  slateBg: 'rgba(100,116,139,0.10)',
};

// ─── Scroll reveal ───────────────────────────────────────────────────────────
function useScrollReveal<T extends HTMLElement = HTMLDivElement>() {
  const ref = useRef<T | null>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting) { setVisible(true); obs.disconnect(); } },
      { threshold: 0.08 },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  return { ref, visible };
}

function RevealSection({ children, className, delay = 0 }: {
  children: React.ReactNode; className?: string; delay?: number;
}) {
  const { ref, visible } = useScrollReveal();
  return (
    <div ref={ref} className={className} style={{
      opacity: visible ? 1 : 0,
      transform: visible ? 'translateY(0)' : 'translateY(28px)',
      transition: 'opacity 0.65s ease, transform 0.65s ease',
      transitionDelay: `${delay}ms`,
    }}>
      {children}
    </div>
  );
}

// ─── Demo data (illustrative, not real customer data) ────────────────────────

type TabKey = 'overview' | 'evidence' | 'trail';

interface DemoEvidence {
  code: string;
  statement: string;
  classification: 'verified_fact' | 'reported_fact' | 'assumption' | 'ai_inference' | 'unverified_claim';
  verification: 'verified' | 'pending' | 'not_verified' | 'failed';
  source: string;
  confidence: number;
  agent: string;
  freshness: 'current' | 'aging' | 'stale';
  verifiedDays: number;
}

const CLASSIFICATION_LABELS: Record<string, { label: string; color: string }> = {
  verified_fact: { label: 'Verified Fact', color: C.green },
  reported_fact: { label: 'Reported Fact', color: C.cyan },
  assumption: { label: 'Assumption', color: C.amber },
  ai_inference: { label: 'AI Inference', color: C.blue },
  unverified_claim: { label: 'Unverified Claim', color: C.red },
};

const VERIFICATION_LABELS: Record<string, { label: string; color: string }> = {
  verified: { label: 'Human Verified', color: C.green },
  pending: { label: 'Verification Pending', color: C.amber },
  not_verified: { label: 'Not Verified', color: C.slate },
  failed: { label: 'Verification Failed', color: C.red },
};

const FRESHNESS_MAP: Record<string, { label: string; color: string }> = {
  current: { label: 'Current', color: C.green },
  aging: { label: 'Aging', color: C.amber },
  stale: { label: 'Stale', color: C.red },
};

const DEMO_EVIDENCE: DemoEvidence[] = [
  { code: 'EVD-001', statement: 'Q3 revenue grew 18% YoY in target market segment', classification: 'verified_fact', verification: 'verified', source: 'Q3 Financial Report · Internal', confidence: 92, agent: 'Financial Strategist', freshness: 'current', verifiedDays: 4 },
  { code: 'EVD-002', statement: 'Competitor X holds 34% market share with aggressive pricing', classification: 'reported_fact', verification: 'verified', source: 'Market Research · External', confidence: 78, agent: 'Market Analyst', freshness: 'current', verifiedDays: 2 },
  { code: 'EVD-003', statement: 'Customer retention will remain above 85% post-expansion', classification: 'assumption', verification: 'pending', source: 'Internal Estimate · Assumption', confidence: 45, agent: 'Risk Analyst', freshness: 'aging', verifiedDays: 38 },
  { code: 'EVD-004', statement: 'Regulatory approval expected within 90 days of filing', classification: 'unverified_claim', verification: 'not_verified', source: 'External Source · Unverified', confidence: 30, agent: 'Execution Lead', freshness: 'stale', verifiedDays: 92 },
  { code: 'EVD-005', statement: 'DACH region shows 23% higher willingness-to-pay vs. baseline', classification: 'ai_inference', verification: 'pending', source: 'AI Analysis · Inference', confidence: 67, agent: 'Market Analyst', freshness: 'current', verifiedDays: 6 },
];

interface DemoAgent {
  role: string;
  icon: LucideIcon;
  position: string;
  confidence: number;
  risks: string[];
}

const DEMO_AGENTS: DemoAgent[] = [
  { role: 'Risk Analyst', icon: AlertTriangle, position: 'Cautious — regulatory timeline is the critical-path risk.', confidence: 72, risks: ['Regulatory delay > 90 days', 'Currency exposure on DACH revenue'] },
  { role: 'Financial Strategist', icon: TrendingUp, position: 'Supportive — phased entry minimizes capital-at-risk.', confidence: 81, risks: ['CAC may exceed projected €340 in early quarters'] },
  { role: 'Devil\'s Advocate', icon: GitBranch, position: 'Skeptical — retention assumption (EVD-003) lacks supporting evidence.', confidence: 38, risks: ['Retention assumption is unvalidated', 'Competitor response not modeled'] },
  { role: 'Market Analyst', icon: Target, position: 'Optimistic — DACH willingness-to-pay signals strong demand.', confidence: 74, risks: ['WTP data from limited sample (n=120)'] },
];

interface DemoTrailEvent {
  type: 'decision_created' | 'evidence_added' | 'agent_analysis' | 'challenge_raised' | 'evidence_verified' | 'snapshot_created' | 'evidence_revised';
  label: string;
  actor: string;
  time: string;
  claim?: string;
}

const TRAIL_META: Record<string, { icon: LucideIcon; color: string }> = {
  decision_created: { icon: FileText, color: C.slate },
  evidence_added: { icon: MessageSquare, color: C.cyan },
  agent_analysis: { icon: Brain, color: C.blue },
  challenge_raised: { icon: GitBranch, color: C.amber },
  evidence_verified: { icon: ShieldCheck, color: C.green },
  snapshot_created: { icon: Camera, color: C.cyan },
  evidence_revised: { icon: History, color: C.purple },
};

const DEMO_TRAIL: DemoTrailEvent[] = [
  { type: 'decision_created', label: 'Decision Created', actor: 'M. Chen', time: 'Oct 1, 09:14' },
  { type: 'evidence_added', label: 'Evidence Added', actor: 'M. Chen', time: 'Oct 1, 10:32', claim: 'EVD-001' },
  { type: 'evidence_verified', label: 'Evidence Verified', actor: 'M. Chen', time: 'Oct 2, 08:45', claim: 'EVD-001' },
  { type: 'agent_analysis', label: 'Agent Analysis', actor: 'Risk Analyst', time: 'Oct 2, 14:20', claim: 'EVD-004' },
  { type: 'challenge_raised', label: 'Challenge Raised', actor: "Devil's Advocate", time: 'Oct 3, 11:15', claim: 'EVD-003' },
  { type: 'evidence_revised', label: 'Evidence Revised', actor: 'Market Analyst', time: 'Oct 3, 16:08', claim: 'EVD-005' },
  { type: 'agent_analysis', label: 'Agent Analysis', actor: 'Financial Strategist', time: 'Oct 4, 09:30', claim: 'EVD-001' },
  { type: 'snapshot_created', label: 'Snapshot Created', actor: 'System', time: 'Oct 4, 16:45' },
  { type: 'evidence_verified', label: 'Evidence Verified', actor: 'M. Chen', time: 'Oct 5, 10:00', claim: 'EVD-002' },
];

const PILLARS: { icon: LucideIcon; title: string; body: string; points: string[] }[] = [
  { icon: Brain, title: 'Decision Intelligence', body: 'Structured deliberation that pressure-tests consequential decisions from every angle before commitment.', points: ['Seven-agent War Room', 'Quick Analysis', 'Live Deliberation', 'Decision Map'] },
  { icon: Shield, title: 'Active Decision Governance', body: 'Codify how decisions are governed — not merely recorded after the fact.', points: ['Decision Policy Engine', 'Policy versioning', 'Governance requirements', 'Decision Ownership'] },
  { icon: ShieldCheck, title: 'Human Authorization', body: 'Keep decision authority with accountable people, with a clear record of every approval.', points: ['Independent approvals', 'Multi-approver workflows', 'Version-bound authorization', 'Delegation of Authority — Upcoming'] },
  { icon: History, title: 'Decision Integrity', body: 'A durable record of what was known, decided, and authorized at every point in time.', points: ['Decision Ledger', 'Evidence ID', 'Decision Trail', 'Decision Replay', 'Version fingerprinting'] },
  { icon: TrendingUp, title: 'Outcome Intelligence', body: 'Connect decisions to the results they were accountable for delivering.', points: ['Performance baselines', 'Success metrics', 'Actual outcome measurements', 'Financial & operational commitments', 'Outcome reviews', 'Benefits realization'] },
  { icon: Eye, title: 'Institutional Intelligence', body: 'Learn how your organization decides — and where its judgment needs strengthening.', points: ['Bias Fingerprint', 'Decision Style', 'Risk Tolerance', 'Agent Alignment', 'Consensus Intelligence', 'Blind Spot Intelligence', 'Decision Velocity', 'Confidence Trajectory', 'Recurring Themes'] },
];

const LIFECYCLE_STAGES: { num: string; icon: LucideIcon; title: string; body: string; upcoming?: boolean }[] = [
  { num: '01', icon: Brain, title: 'Deliberate', body: 'Intelligent deliberation surfaces evidence, assumptions, risks, and competing perspectives before a decision is made.' },
  { num: '02', icon: Shield, title: 'Govern', body: 'Decision policies define ownership, evidence requirements, authorization thresholds, and governance obligations.' },
  { num: '03', icon: UserCog, title: 'Authorize', body: 'Accountable humans review the record and grant — or withhold — authorization, with every approval bound to the version it authorized.' },
  { num: '04', icon: ShieldCheck, title: 'Assure', body: 'Governance assurance verifies that authorized decisions meet their policy requirements and obligations.', upcoming: true },
  { num: '05', icon: TrendingUp, title: 'Measure', body: 'Committed outcomes are measured against baselines and success metrics, distinguishing underperformance from unmeasured results.' },
  { num: '06', icon: History, title: 'Learn', body: 'Institutional intelligence turns every decision into lasting insight — biases, blind spots, velocity, and recurring themes.' },
];

const USE_CASES: { icon: LucideIcon; title: string; body: string; question: string }[] = [
  { icon: Briefcase, title: 'Executive Leadership', body: 'Give executive teams a governed path from deliberation to authorization — with the evidence and approvals behind every consequential call on the record.', question: 'Should we consolidate our regional operations into two hubs?' },
  { icon: Scale, title: 'Boards & Investment Committees', body: 'Give boards and committees the verified evidence, dissenting perspectives, and authorization trail they need before approving capital.', question: 'Does this acquisition case withstand independent challenge?' },
  { icon: Brain, title: 'AI Transformation', body: 'Bring governance and accountability to AI-assisted decisions — AI intelligence proposes, accountable humans authorize, and the record shows who decided what.', question: 'Which decisions should AI be allowed to prepare — and who signs off?' },
  { icon: TrendingUp, title: 'Finance & Procurement', body: 'Tie financial commitments to structured approvals, complete information, and auditable authorization before spend is released.', question: 'Is this supplier award properly authorized against our procurement policies?' },
  { icon: Shield, title: 'Risk & Compliance', body: 'See which decisions met their governance requirements, which carried confirmed exceptions, and where obligations remain outstanding.', question: 'Which authorized decisions are operating outside policy?' },
  { icon: Target, title: 'Strategy & Transformation', body: 'Carry major strategic bets through structured deliberation, explicit ownership, and measurable outcome commitments.', question: 'What evidence would change our market entry decision?' },
  { icon: Building2, title: 'Government & Public Institutions', body: 'Support public decisions with traceable evidence, documented authority, and records that stand up to institutional scrutiny.', question: 'Can we show who authorized this programme, and on what evidence?' },
  { icon: Network, title: 'Programme Management', body: 'Keep programme decisions, dependencies, and outcome reviews connected to the people accountable for delivery.', question: 'Are our milestone decisions delivering the benefits we committed to?' },
];

const SECURITY_FEATURES: { icon: LucideIcon; title: string; body: string }[] = [
  { icon: Lock, title: 'Role-Based Access Control', body: 'Permissions are enforced by role across organizations and workspaces. Only invited members can view, contribute to, or manage a decision.' },
  { icon: Shield, title: 'Organization & Workspace Permissions', body: 'Decisions live in private workspaces scoped to their organization, with owner and admin controls over governance settings.' },
  { icon: CheckCircle, title: 'Structured Approvals', body: 'Multi-approver workflows keep decision authority with accountable people, and every approval is bound to the decision version it authorized.' },
  { icon: FileText, title: 'Version-Bound Records', body: 'Decision records, evidence, and authorizations are bound to decision versions, so the record shows exactly what was approved, and when.' },
  { icon: Eye, title: 'Evidence Fingerprinting', body: 'Every piece of evidence carries a unique identifier, provenance, and version fingerprint that make claims traceable to their source.' },
  { icon: History, title: 'Traceable Governance Activity', body: 'Ownership assignments, policy changes, approvals, and reviews are preserved as a traceable record of governance activity.' },
  { icon: ShieldCheck, title: 'Privacy-Conscious Processing', body: 'Workspace data is processed via the OpenAI API, which does not use API request data to train or improve its models. Your decision content is not used for public model training.' },
];

// ─── Pill component ──────────────────────────────────────────────────────────
function UpcomingBadge({ small }: { small?: boolean }) {
  return (
    <span
      className={small ? 'text-[9px] font-bold px-1.5 py-0.5 rounded' : 'text-[10px] font-bold px-2 py-1 rounded'}
      style={{ background: C.amberBg, color: C.amber, whiteSpace: 'nowrap' as const }}
    >
      Upcoming
    </span>
  );
}

function Pill({ label, color, mono }: { label: string; color: string; mono?: boolean }) {
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        fontSize: '10px',
        fontWeight: 700,
        padding: '2px 8px',
        borderRadius: '4px',
        color,
        background: `${color}1a`,
        fontFamily: mono ? MONO : undefined,
        letterSpacing: mono ? 0 : '0.04em',
        whiteSpace: 'nowrap' as const,
      }}
    >
      {label}
    </span>
  );
}

// ─── Product Preview (the centerpiece) ───────────────────────────────────────

function ProductPreview() {
  const [tab, setTab] = useState<TabKey>('overview');

  return (
    <div
      className="rounded-xl overflow-hidden"
      style={{
        background: WHITE,
        border: `1px solid ${BORDER}`,
        boxShadow: '0 20px 56px rgba(15,23,42,0.12), 0 4px 16px rgba(15,23,42,0.04)',
      }}
    >
      {/* App frame top bar */}
      <div className="flex items-center gap-3 px-3 sm:px-4 py-2" style={{ borderBottom: `1px solid ${BORDER}`, background: BG_ALT }}>
        <div className="flex items-center gap-1.5">
          <div className="w-2.5 h-2.5 rounded-full" style={{ background: '#e2e8f0' }} />
          <div className="w-2.5 h-2.5 rounded-full" style={{ background: '#e2e8f0' }} />
          <div className="w-2.5 h-2.5 rounded-full" style={{ background: '#e2e8f0' }} />
        </div>
        <div className="flex items-center gap-2 ml-1 sm:ml-2">
          <div className="w-5 h-5 rounded flex items-center justify-center text-[9px] font-black" style={{ background: INK, color: WHITE }}>M</div>
          <span className="text-xs font-semibold truncate" style={{ color: INK }}>Market Entry: DACH Expansion</span>
          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded whitespace-nowrap" style={{ background: C.blueBg, color: C.blue }}>IN DEBATE</span>
        </div>
        <span className="ml-auto text-[10px] hidden lg:block" style={{ color: SLATE_LIGHT }}>Illustrative demo data</span>
      </div>

      {/* Body — sidebar + main */}
      <div className="flex" style={{ minHeight: '440px' }}>
        {/* Sidebar */}
        <div className="hidden md:flex flex-col gap-0.5 p-2.5 shrink-0" style={{ width: '184px', borderRight: `1px solid ${BORDER_SOFT}`, background: BG_ALT }}>
          <p className="text-[10px] font-bold uppercase mb-1.5 px-2" style={{ color: SLATE_LIGHT, letterSpacing: '0.08em' }}>Workspace</p>
          {[
            { label: 'Team Chat', icon: MessageSquare },
            { label: 'War Room', icon: Brain, active: true },
            { label: 'Decision Map', icon: Target },
            { label: 'Decision Trail', icon: History },
            { label: 'Ownership', icon: UserCog },
          ].map((item) => (
            <div key={item.label} className="flex items-center gap-2 px-2 py-1.5 rounded-md text-xs transition-colors" style={{ color: item.active ? INK : SLATE, background: item.active ? WHITE : 'transparent', fontWeight: item.active ? 600 : 400, border: item.active ? `1px solid ${BORDER_SOFT}` : '1px solid transparent' }}>
              <item.icon className="w-3.5 h-3.5 shrink-0" style={{ color: item.active ? BLUE : SLATE_LIGHT }} />
              {item.label}
            </div>
          ))}

          <div className="mt-3 pt-2.5" style={{ borderTop: `1px solid ${BORDER_SOFT}` }}>
            <p className="text-[10px] font-bold uppercase mb-1.5 px-2" style={{ color: SLATE_LIGHT, letterSpacing: '0.08em' }}>Agents</p>
            {DEMO_AGENTS.slice(0, 4).map((a) => (
              <div key={a.role} className="flex items-center gap-2 px-2 py-1.5 rounded-md text-xs" style={{ color: SLATE }}>
                <div className="w-5 h-5 rounded flex items-center justify-center shrink-0" style={{ background: C.blueBg }}>
                  <a.icon className="w-3 h-3" style={{ color: C.blue }} />
                </div>
                <span className="truncate">{a.role}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Main panel */}
        <div className="flex-1 min-w-0">
          {/* Tab bar */}
          <div className="flex items-center gap-0.5 px-3 sm:px-4 py-1.5" style={{ borderBottom: `1px solid ${BORDER_SOFT}` }}>
            {([
              { key: 'overview' as TabKey, label: 'Decision Overview' },
              { key: 'evidence' as TabKey, label: 'Evidence Intelligence' },
              { key: 'trail' as TabKey, label: 'Decision Trail' },
            ]).map((t) => (
              <button
                key={t.key}
                onClick={() => setTab(t.key)}
                className="px-3 py-1.5 text-xs font-semibold rounded-md transition-all duration-200"
                style={{
                  background: tab === t.key ? C.blueBg : 'transparent',
                  color: tab === t.key ? C.blue : SLATE_MID,
                  border: 'none',
                  cursor: 'pointer',
                  boxShadow: tab === t.key ? 'inset 0 -2px 0 0 ' + C.blue : 'none',
                }}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* Tab content */}
          <div className="p-3 sm:p-4" style={{ minHeight: '360px' }}>
            {tab === 'overview' && <OverviewTab />}
            {tab === 'evidence' && <EvidenceTab />}
            {tab === 'trail' && <TrailTab />}
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Overview tab ────────────────────────────────────────────────────────────

function OverviewTab() {
  return (
    <div style={{ animation: 'tabFade 0.3s ease' }}>
      {/* Decision title banner */}
      <div className="p-4 rounded-lg mb-3" style={{ background: WHITE, border: `1px solid ${BORDER}` }}>
        <div className="flex items-start justify-between gap-3 mb-2">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase mb-1" style={{ color: SLATE_LIGHT, letterSpacing: '0.08em' }}>Decision</p>
            <h3 className="text-base font-bold leading-snug" style={{ color: INK }}>Should we enter the DACH market in Q1 2026?</h3>
          </div>
          <span className="text-[10px] font-bold px-2 py-1 rounded whitespace-nowrap shrink-0" style={{ background: C.blueBg, color: C.blue }}>IN DEBATE</span>
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          <Pill label="Strategic" color={C.slate} />
          <Pill label="High Impact" color={C.amber} />
          <Pill label="Q1 2026" color={C.cyan} />
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-3">
        {/* Decision metadata */}
        <div className="p-3.5 rounded-lg" style={{ background: BG_ALT, border: `1px solid ${BORDER_SOFT}` }}>
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span style={{ color: SLATE_MID }}>Decision Owner</span>
              <span className="font-semibold" style={{ color: INK }}>M. Chen</span>
            </div>
            <div className="h-px" style={{ background: BORDER_SOFT }} />
            <div className="flex items-center justify-between text-xs">
              <span style={{ color: SLATE_MID }}>Evidence Items</span>
              <span className="font-semibold" style={{ color: INK }}>
                {DEMO_EVIDENCE.length} total
                <span className="ml-1.5 font-bold" style={{ color: C.green }}>{DEMO_EVIDENCE.filter(e => e.verification === 'verified').length} verified</span>
              </span>
            </div>
            <div className="h-px" style={{ background: BORDER_SOFT }} />
            <div className="flex items-center justify-between text-xs">
              <span style={{ color: SLATE_MID }}>Open Challenges</span>
              <span className="font-bold" style={{ color: C.amber }}>1 active</span>
            </div>
            <div className="h-px" style={{ background: BORDER_SOFT }} />
            <div className="flex items-center justify-between text-xs">
              <span style={{ color: SLATE_MID }}>Contributors</span>
              <span className="font-semibold" style={{ color: INK }}>4 members</span>
            </div>
          </div>
        </div>

        {/* Health score visual */}
        <div className="p-3.5 rounded-lg" style={{ background: BG_ALT, border: `1px solid ${BORDER_SOFT}` }}>
          <div className="flex items-center justify-between mb-2.5">
            <p className="text-[10px] font-bold uppercase" style={{ color: SLATE_LIGHT, letterSpacing: '0.08em' }}>Decision Health</p>
            <span className="text-[10px] font-bold" style={{ color: C.amber }}>Developing</span>
          </div>
          <div className="flex items-center gap-4">
            <ScoreRing score={62} label="Score" color={C.amber} />
            <div className="flex-1 space-y-2">
              <ScoreBar label="Financial" score={71} color={C.green} />
              <ScoreBar label="Operational" score={58} color={C.amber} />
              <ScoreBar label="Alignment" score={55} color={C.amber} />
            </div>
          </div>
        </div>
      </div>

      {/* Agent analysis preview */}
      <div className="mt-3">
        <div className="flex items-center justify-between mb-2.5">
          <p className="text-[10px] font-bold uppercase" style={{ color: SLATE_LIGHT, letterSpacing: '0.08em' }}>Specialized AI Agents</p>
          <span className="text-[10px]" style={{ color: SLATE_LIGHT }}>4 perspectives</span>
        </div>
        <div className="grid sm:grid-cols-2 gap-2.5">
          {DEMO_AGENTS.map((agent) => (
            <div key={agent.role} className="p-3 rounded-lg" style={{ background: WHITE, border: `1px solid ${BORDER_SOFT}` }}>
              <div className="flex items-center gap-2 mb-1.5">
                <div className="w-6 h-6 rounded-md flex items-center justify-center shrink-0" style={{ background: C.blueBg }}>
                  <agent.icon className="w-3.5 h-3.5" style={{ color: C.blue }} />
                </div>
                <span className="text-xs font-bold" style={{ color: INK }}>{agent.role}</span>
                <span className="ml-auto text-[10px] font-bold shrink-0" style={{ color: agent.confidence >= 70 ? C.green : agent.confidence >= 50 ? C.amber : C.red }}>
                  {agent.confidence}%
                </span>
              </div>
              <p className="text-xs leading-relaxed mb-1.5" style={{ color: SLATE }}>{agent.position}</p>
              {agent.risks.length > 0 && (
                <div className="flex flex-col gap-1">
                  {agent.risks.map((r, i) => (
                    <div key={i} className="flex items-center gap-1.5 text-[11px]" style={{ color: SLATE_MID }}>
                      <AlertTriangle className="w-3 h-3 shrink-0" style={{ color: C.amber }} />
                      {r}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function ScoreRing({ score, label, color }: { score: number; label: string; color: string }) {
  const circumference = 2 * Math.PI * 26;
  const offset = circumference - (score / 100) * circumference;
  return (
    <div className="relative shrink-0" style={{ width: '64px', height: '64px' }}>
      <svg width="64" height="64" viewBox="0 0 64 64">
        <circle cx="32" cy="32" r="26" fill="none" stroke={BORDER} strokeWidth="4" />
        <circle
          cx="32" cy="32" r="26" fill="none" stroke={color} strokeWidth="4"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          strokeLinecap="round"
          transform="rotate(-90 32 32)"
          style={{ transition: 'stroke-dashoffset 0.6s ease' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-base font-bold leading-none" style={{ color: INK }}>{score}</span>
        <span className="text-[8px] font-bold uppercase mt-0.5" style={{ color: SLATE_LIGHT }}>{label}</span>
      </div>
    </div>
  );
}

function ScoreBar({ label, score, color }: { label: string; score: number; color: string }) {
  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <span className="text-[11px] font-medium" style={{ color: SLATE_MID }}>{label}</span>
        <span className="text-[11px] font-bold" style={{ color: INK }}>{score}</span>
      </div>
      <div className="h-1.5 rounded-full overflow-hidden" style={{ background: BORDER }}>
        <div className="h-full rounded-full" style={{ width: `${score}%`, background: color, transition: 'width 0.6s ease' }} />
      </div>
    </div>
  );
}

// ─── Evidence tab ────────────────────────────────────────────────────────────

function EvidenceTab() {
  return (
    <div style={{ animation: 'tabFade 0.3s ease' }}>
      {/* Stale warning */}
      <div className="flex items-center gap-2 px-3 py-2 rounded-lg mb-2.5 text-xs" style={{ background: C.redBg, color: C.red }}>
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
        This decision relies on 1 piece of stale evidence — worth re-verifying before committing.
      </div>

      {/* Evidence list */}
      <div className="space-y-2">
        {DEMO_EVIDENCE.map((ev) => {
          const cls = CLASSIFICATION_LABELS[ev.classification];
          const ver = VERIFICATION_LABELS[ev.verification];
          const fresh = FRESHNESS_MAP[ev.freshness];

          return (
            <div
              key={ev.code}
              className="flex items-start gap-2.5 p-2.5 rounded-lg"
              style={{
                background: WHITE,
                border: `1px solid ${BORDER_SOFT}`,
                borderLeft: `3px solid ${cls.color}`,
              }}
            >
              {/* Claim code */}
              <div className="shrink-0 pt-0.5">
                <span
                  className="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold"
                  style={{ fontFamily: MONO, background: `${cls.color}1a`, color: cls.color }}
                >
                  {ev.code}
                </span>
              </div>

              {/* Content */}
              <div className="flex-1 min-w-0">
                <p className="text-xs leading-relaxed mb-1.5" style={{ color: INK }}>{ev.statement}</p>
                <div className="flex items-center gap-1.5 flex-wrap mb-1">
                  <Pill label={cls.label} color={cls.color} />
                  <Pill label={ver.label} color={ver.color} />
                  <span className="text-[10px]" style={{ color: SLATE_LIGHT }}>
                    {ev.agent} · {ev.confidence}%
                  </span>
                </div>
                <div className="flex items-center gap-2 text-[10px]" style={{ color: SLATE_LIGHT }}>
                  <span>{ev.source}</span>
                  <span style={{ color: fresh.color }}>{ev.freshness === 'current' ? '●' : ev.freshness === 'aging' ? '◐' : '○'} {fresh.label} · {ev.verifiedDays}d ago</span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── Trail tab ───────────────────────────────────────────────────────────────

function TrailTab() {
  return (
    <div style={{ animation: 'tabFade 0.3s ease' }}>
      <div className="flex items-center justify-between mb-2.5">
        <p className="text-[10px] font-bold uppercase" style={{ color: SLATE_LIGHT, letterSpacing: '0.08em' }}>Audit Trail ({DEMO_TRAIL.length})</p>
        <span className="text-[10px]" style={{ color: SLATE_LIGHT }}>Point-in-time · Snapshot · Export</span>
      </div>

      <div className="relative">
        {DEMO_TRAIL.map((evt, i) => {
          const meta = TRAIL_META[evt.type];
          const isLast = i === DEMO_TRAIL.length - 1;

          return (
            <div key={i} className="flex gap-2.5 mb-2 last:mb-0 relative">
              {!isLast && (
                <div className="absolute left-[12px] top-7 bottom-0 w-px" style={{ background: BORDER }} />
              )}
              <div
                className="w-[25px] h-[25px] rounded-full flex items-center justify-center shrink-0 relative z-10"
                style={{ background: `${meta.color}18` }}
              >
                <meta.icon className="w-3 h-3" style={{ color: meta.color }} />
              </div>
              <div
                className="flex-1 p-2 rounded-lg"
                style={{ background: BG_ALT, border: `1px solid ${BORDER_SOFT}` }}
              >
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold" style={{ color: meta.color }}>{evt.label}</span>
                  <span className="text-[10px] ml-auto" style={{ fontFamily: MONO, color: SLATE_LIGHT }}>{evt.time}</span>
                </div>
                <div className="flex items-center gap-2 text-[10px] mt-0.5" style={{ color: SLATE_MID }}>
                  <span>by {evt.actor}</span>
                  {evt.claim && (
                    <span
                      className="inline-block px-1.5 py-0.5 rounded font-bold"
                      style={{ fontFamily: MONO, background: `${meta.color}1a`, color: meta.color }}
                    >
                      {evt.claim}
                    </span>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── Hero ────────────────────────────────────────────────────────────────────

function HeroSection() {
  return (
    <section style={{ background: WHITE }} className="py-16 sm:py-24">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid lg:grid-cols-[0.9fr_1.1fr] items-center gap-12 lg:gap-14">
          <div>
            <span className="inline-flex items-center gap-2 text-xs font-bold tracking-[0.12em] uppercase px-3 py-2 rounded-full mb-7" style={{ color: BLUE, background: C.blueBg }}><ShieldCheck className="w-4 h-4" /> Enterprise Decision Governance Infrastructure</span>
            <h1 className="text-4xl sm:text-5xl lg:text-[3.55rem] font-bold tracking-[-0.045em] leading-[1.12] mb-6" style={{ color: INK }}>
              Govern decisions before they become liabilities.
            </h1>
            <p className="text-base sm:text-lg leading-8 mb-8" style={{ color: SLATE }}>Poddle AI is a unified platform for consequential decisions: intelligent deliberation, policy-driven authorization, auditable evidence, and outcome accountability.</p>
            <div className="flex flex-wrap gap-3 mb-8">
              <a {...DEMO_LINK_PROPS} className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-lg text-white font-semibold text-sm hover:opacity-90" style={{ background: BLUE }}>Book a Demo <ArrowRight className="w-4 h-4" /></a>
              <a href="#product-in-action" className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-lg font-semibold text-sm hover:bg-slate-50" style={{ border: `1px solid ${BORDER}`, color: INK }}>Explore Poddle AI <ChevronRight className="w-4 h-4" /></a>
            </div>
            <div className="flex flex-wrap gap-4 text-xs" style={{ color: SLATE_MID }}>{['Intelligent Deliberation', 'Policy-driven Governance', 'Human Authorization', 'Outcome Accountability'].map(item => <span key={item} className="inline-flex items-center gap-1.5"><CheckCircle className="w-4 h-4" style={{ color: BLUE }} />{item}</span>)}</div>
          </div>
          <div className="min-w-0"><ProductPreview /></div>
        </div>
        <p className="text-xs text-center mt-5" style={{ color: SLATE_LIGHT }}>Interactive illustrative example — not a real customer decision.</p>
      </div>
    </section>
  );
}

// ─── Trusted-by logo strip ───────────────────────────────────────────────────

type TrustedBusiness = {
  id: string;
  name: string;
  href: string;
  image: string;
  width: number;
  height: number;
  description: string;
};

const TRUSTED_BUSINESSES: TrustedBusiness[] = [
  {
    id: 'kallotok', name: 'KalloTok Technologies Ltd',
    href: 'https://kallotok.com', image: '/partners/kallotok.png', width: 40, height: 40,
    description: 'Uses Poddle AI to evaluate product strategy, creator monetization models, and platform governance decisions.',
  },
  {
    id: 'intelnet', name: 'IntelNet',
    href: 'https://intelnet.app', image: '/partners/intelnet.png', width: 40, height: 40,
    description: 'Uses Poddle AI to challenge assumptions, evaluate risk intelligence strategies, and prioritize product development decisions.',
  },
  {
    id: 'atlantic-review', name: 'Atlantic Review',
    href: 'https://atlantic-review.com', image: '/partners/atlantic-review.png', width: 141, height: 68,
    description: 'Uses Poddle AI to assess editorial priorities, evaluate policy research directions, and support evidence-backed strategic decisions.',
  },
];

function TrustedBySection() {
  const [activeLogo, setActiveLogo] = useState<string | null>(null);
  const [mobileInfo, setMobileInfo] = useState<string | null>(null);

  return (
    <section className="py-10 sm:py-12" style={{ background: BG_ALT, borderTop: `1px solid ${BORDER_SOFT}`, borderBottom: `1px solid ${BORDER_SOFT}` }}>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-center mb-3" style={{ color: SLATE_MID }}>
          Powering Real-World Decisions
        </p>
        <p className="text-sm text-center mb-8" style={{ color: SLATE }}>
          Businesses using Poddle AI for evidence-backed, accountable decision-making.
        </p>
        <div className="flex flex-wrap items-start justify-center gap-x-12 gap-y-6">
          {TRUSTED_BUSINESSES.map((business) => {
            const visible = activeLogo === business.id;
            const expanded = mobileInfo === business.id;
            return (
              <div key={business.id} className="relative flex flex-col items-center justify-center" style={{ minWidth: business.width === 141 ? 141 : 80 }}>
                <a
                  href={business.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Visit ${business.name}`}
                  aria-describedby={`trusted-description-${business.id}`}
                  onMouseEnter={() => setActiveLogo(business.id)}
                  onMouseLeave={() => setActiveLogo(null)}
                  onFocus={() => setActiveLogo(business.id)}
                  onBlur={() => setActiveLogo(null)}
                  className="flex items-center justify-center transition-transform duration-200 hover:scale-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600"
                  style={{ minHeight: 68 }}
                >
                  <img src={business.image} alt={business.name} width={business.width} height={business.height} style={{ objectFit: 'contain' }} />
                </a>
                <div
                  id={`trusted-description-${business.id}`}
                  role="tooltip"
                  aria-hidden={!visible}
                  className="hidden md:block"
                  style={{
                    position: 'absolute', top: '100%', left: '50%',
                    transform: `translate(-50%, ${visible ? '4px' : '-3px'})`,
                    width: 270, maxWidth: '80vw', padding: '13px 15px',
                    borderRadius: 10, background: WHITE, color: SLATE,
                    border: `1px solid ${BORDER}`, boxShadow: '0 12px 30px rgba(15,23,42,0.14)',
                    fontSize: 12, lineHeight: 1.6, textAlign: 'left',
                    opacity: visible ? 1 : 0, visibility: visible ? 'visible' : 'hidden',
                    pointerEvents: 'none', zIndex: 100,
                    transition: 'opacity 180ms ease, transform 180ms ease, visibility 180ms ease',
                  }}
                >
                  <strong style={{ display: 'block', color: INK, marginBottom: 4 }}>{business.name}</strong>
                  {business.description}
                </div>
                <button
                  type="button"
                  className="md:hidden mt-1 text-xs px-2 py-1 rounded"
                  style={{ color: BLUE, background: C.blueBg }}
                  aria-expanded={expanded}
                  aria-controls={`trusted-mobile-${business.id}`}
                  onClick={() => setMobileInfo(expanded ? null : business.id)}
                >
                  {expanded ? 'Close' : 'About'}
                </button>
                {expanded && (
                  <div id={`trusted-mobile-${business.id}`} className="md:hidden mt-2 rounded-lg p-3 text-xs leading-relaxed" style={{ width: 200, background: WHITE, color: SLATE, border: `1px solid ${BORDER}` }}>
                    {business.description}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function ProblemSection() {
  return <section className="py-20 sm:py-24" style={{ background: BG_ALT, borderTop: `1px solid ${BORDER_SOFT}` }}>
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid md:grid-cols-2 gap-10 items-center">
      <div><p className="text-xs font-bold tracking-[0.16em] uppercase mb-4" style={{ color: BLUE }}>The problem</p><h2 className="text-3xl sm:text-4xl font-bold tracking-tight leading-tight" style={{ color: INK }}>Intelligence alone is not accountability.</h2></div>
      <div><p className="text-base leading-8" style={{ color: SLATE }}>Organizations have more intelligence than ever — yet consequential decisions still fail the same tests. Who owns the decision? What evidence supports it? Which policies apply? Who authorized it? And did it deliver what it promised?</p><p className="font-semibold mt-4" style={{ color: BLUE }}>Poddle AI closes that gap — turning intelligence into governed, authorized, accountable decisions.</p></div>
    </div>
  </section>;
}

function DecisionReplaySection() {
  const [view, setView] = useState<'then' | 'now'>('then');
  return <section id="decision-replay" className="py-20 sm:py-28" style={{ background: WHITE }}>
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid lg:grid-cols-2 gap-12 items-center">
      <div><p className="text-xs font-bold tracking-[0.16em] uppercase mb-4" style={{ color: BLUE }}>Decision replay</p><h2 className="text-3xl sm:text-4xl font-bold tracking-tight mb-5" style={{ color: INK }}>Know what you knew. See what changed.</h2><p className="text-base leading-8 mb-5" style={{ color: SLATE }}>Preserve the evidence, assumptions, rationale and approvals associated with a decision at a point in time. Revisit the record when new information becomes available without rewriting history.</p><p className="text-sm" style={{ color: SLATE_MID }}>Illustrative comparison; real records and snapshots remain in your workspace.</p></div>
      <div className="rounded-2xl p-6 sm:p-8" style={{ border: `1px solid ${BORDER}`, boxShadow: '0 18px 55px rgba(15,23,42,0.07)' }}>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6"><span className="text-sm font-bold" style={{ color: INK }}>Market expansion · DEC-024</span><span className="text-xs px-3 py-1 rounded-full" style={{ color: C.blue, background: C.blueBg }}>Illustrative record</span></div>
        <div className="grid grid-cols-2 gap-2 mb-6" role="group" aria-label="Compare decision snapshots"><button aria-pressed={view === 'then'} onClick={() => setView('then')} className="rounded-lg px-3 py-3 text-sm font-semibold" style={{ background: view === 'then' ? BLUE : BG_ALT, color: view === 'then' ? WHITE : SLATE }}>At approval</button><button aria-pressed={view === 'now'} onClick={() => setView('now')} className="rounded-lg px-3 py-3 text-sm font-semibold" style={{ background: view === 'now' ? BLUE : BG_ALT, color: view === 'now' ? WHITE : SLATE }}>After new evidence</button></div>
        <div className="rounded-xl p-5" style={{ background: BG_ALT, border: `1px solid ${BORDER_SOFT}` }}>
          <p className="text-xs uppercase font-bold tracking-wider mb-3" style={{ color: SLATE_MID }}>{view === 'then' ? 'Original decision context' : 'Subsequent review context'}</p>
          <h3 className="font-bold text-lg mb-3" style={{ color: INK }}>{view === 'then' ? 'Proceed with a limited pilot' : 'Reassess the expansion assumptions'}</h3>
          <div className="space-y-3 text-sm" style={{ color: SLATE }}><p><strong>Evidence:</strong> {view === 'then' ? 'Market demand study and preliminary cost model' : 'Updated operating cost estimates and pilot feedback'}</p><p><strong>Uncertainty:</strong> {view === 'then' ? 'Revenue growth remains an assumption' : 'New evidence changes the projected payback period'}</p><p><strong>Record:</strong> {view === 'then' ? 'Original rationale and approvals preserved' : 'New review linked to the original snapshot'}</p></div>
        </div>
        <p className="text-xs mt-4" style={{ color: SLATE_MID }}>Historical context is preserved; new findings do not silently replace earlier reasoning.</p>
      </div>
    </div>
  </section>;
}

// ─── Workflow stage previews ───────────────────────────────────────────────

type StageKey = 0 | 1 | 2 | 3 | 4 | 5;

function PreviewFrame({ children, label }: { children: React.ReactNode; label: string }) {
  return (
    <div
      className="rounded-xl overflow-hidden"
      style={{
        background: WHITE,
        border: `1px solid ${BORDER}`,
        boxShadow: '0 12px 40px rgba(15,23,42,0.10), 0 2px 8px rgba(15,23,42,0.03)',
      }}
    >
      <div className="flex items-center gap-2 px-3 py-2" style={{ borderBottom: `1px solid ${BORDER_SOFT}`, background: BG_ALT }}>
        <div className="flex items-center gap-1">
          <div className="w-2 h-2 rounded-full" style={{ background: '#e2e8f0' }} />
          <div className="w-2 h-2 rounded-full" style={{ background: '#e2e8f0' }} />
          <div className="w-2 h-2 rounded-full" style={{ background: '#e2e8f0' }} />
        </div>
        <span className="text-[10px] font-medium ml-2" style={{ color: SLATE_LIGHT }}>{label}</span>
        <span className="ml-auto text-[9px] hidden sm:block" style={{ color: SLATE_LIGHT }}>Illustrative demo</span>
      </div>
      <div className="p-3 sm:p-4" style={{ minHeight: '380px' }}>
        {children}
      </div>
    </div>
  );
}

function StageDefinePreview() {
  return (
    <div style={{ animation: 'tabFade 0.3s ease' }}>
      <div className="p-3.5 rounded-lg mb-3" style={{ background: BG_ALT, border: `1px solid ${BORDER_SOFT}` }}>
        <p className="text-[10px] font-bold uppercase mb-1.5" style={{ color: SLATE_LIGHT, letterSpacing: '0.08em' }}>Decision Question</p>
        <h3 className="text-sm font-bold leading-snug mb-3" style={{ color: INK }}>Should we enter the DACH market in Q1 2026?</h3>
        <div className="flex items-center gap-1.5 flex-wrap mb-3">
          <Pill label="Strategic" color={C.slate} />
          <Pill label="In Debate" color={C.blue} />
          <Pill label="High Impact" color={C.amber} />
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span style={{ color: SLATE_MID }}>Decision Owner</span>
            <span className="font-medium" style={{ color: INK }}>M. Chen</span>
          </div>
          <div className="flex items-center justify-between text-xs">
            <span style={{ color: SLATE_MID }}>Contributors</span>
            <span className="font-medium" style={{ color: INK }}>4 members</span>
          </div>
          <div className="flex items-center justify-between text-xs">
            <span style={{ color: SLATE_MID }}>Created</span>
            <span className="font-medium" style={{ color: INK }}>Oct 1, 2026</span>
          </div>
        </div>
      </div>
      <div className="p-3.5 rounded-lg" style={{ background: WHITE, border: `1px solid ${BORDER_SOFT}` }}>
        <p className="text-[10px] font-bold uppercase mb-2" style={{ color: SLATE_LIGHT, letterSpacing: '0.08em' }}>Objectives</p>
        <div className="space-y-1.5">
          {['Establish presence in German-speaking markets', 'Achieve €5M ARR within 24 months', 'Minimize capital-at-risk through phased entry'].map((obj) => (
            <div key={obj} className="flex items-center gap-2 text-xs" style={{ color: SLATE }}>
              <Target className="w-3 h-3 shrink-0" style={{ color: BLUE }} />
              {obj}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function StageEvidencePreview() {
  return (
    <div style={{ animation: 'tabFade 0.3s ease' }}>
      <div className="space-y-2">
        {DEMO_EVIDENCE.slice(0, 4).map((ev) => {
          const cls = CLASSIFICATION_LABELS[ev.classification];
          const ver = VERIFICATION_LABELS[ev.verification];
          const fresh = FRESHNESS_MAP[ev.freshness];
          return (
            <div
              key={ev.code}
              className="p-2.5 rounded-lg"
              style={{ background: WHITE, border: `1px solid ${BORDER_SOFT}`, borderLeft: `3px solid ${cls.color}` }}
            >
              <div className="flex items-center gap-1.5 mb-1.5">
                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold" style={{ fontFamily: MONO, background: `${cls.color}1a`, color: cls.color }}>{ev.code}</span>
                <Pill label={cls.label} color={cls.color} />
                <Pill label={ver.label} color={ver.color} />
              </div>
              <p className="text-xs leading-relaxed mb-1.5" style={{ color: INK }}>{ev.statement}</p>
              <div className="flex items-center gap-2 text-[10px]" style={{ color: SLATE_LIGHT }}>
                <span>{ev.source}</span>
                <span style={{ color: fresh.color }}>{ev.freshness === 'current' ? '●' : ev.freshness === 'aging' ? '◐' : '○'} {fresh.label}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function StageAnalyzePreview() {
  return (
    <div style={{ animation: 'tabFade 0.3s ease' }}>
      <div className="grid sm:grid-cols-2 gap-2.5 mb-2.5">
        {DEMO_AGENTS.slice(0, 4).map((agent) => (
          <div key={agent.role} className="p-2.5 rounded-lg" style={{ background: WHITE, border: `1px solid ${BORDER_SOFT}` }}>
            <div className="flex items-center gap-2 mb-1.5">
              <div className="w-6 h-6 rounded-md flex items-center justify-center shrink-0" style={{ background: C.blueBg }}>
                <agent.icon className="w-3.5 h-3.5" style={{ color: C.blue }} />
              </div>
              <span className="text-xs font-bold truncate" style={{ color: INK }}>{agent.role}</span>
              <span className="ml-auto text-[10px] font-bold shrink-0" style={{ color: agent.confidence >= 70 ? C.green : agent.confidence >= 50 ? C.amber : C.red }}>
                {agent.confidence}%
              </span>
            </div>
            <p className="text-[11px] leading-relaxed mb-1.5" style={{ color: SLATE }}>{agent.position}</p>
            {agent.risks.length > 0 && (
              <div className="flex items-center gap-1 text-[10px]" style={{ color: C.amber }}>
                <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
                <span className="truncate">{agent.risks[0]}</span>
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="p-2.5 rounded-lg" style={{ background: C.amberBg, border: `1px solid ${C.amber}33` }}>
        <div className="flex items-center gap-2 text-xs" style={{ color: C.amber }}>
          <GitBranch className="w-3.5 h-3.5 shrink-0" />
          <span className="font-bold">Conflict detected</span>
        </div>
        <p className="text-[11px] leading-relaxed mt-1" style={{ color: SLATE }}>Devil's Advocate challenges EVD-003 — retention assumption lacks supporting evidence.</p>
      </div>
    </div>
  );
}

function StagePreservePreview() {
  return (
    <div style={{ animation: 'tabFade 0.3s ease' }}>
      <div className="flex items-center justify-between mb-2.5">
        <p className="text-[10px] font-bold uppercase" style={{ color: SLATE_LIGHT, letterSpacing: '0.08em' }}>Decision Trail</p>
        <span className="text-[10px]" style={{ color: SLATE_LIGHT }}>Snapshot · Export</span>
      </div>
      <div className="relative">
        {DEMO_TRAIL.slice(0, 7).map((evt, i) => {
          const meta = TRAIL_META[evt.type];
          const isLast = i === 6;
          return (
            <div key={i} className="flex gap-2.5 mb-2 last:mb-0 relative">
              {!isLast && <div className="absolute left-[11px] top-6 bottom-0 w-px" style={{ background: BORDER }} />}
              <div className="w-[23px] h-[23px] rounded-full flex items-center justify-center shrink-0 relative z-10" style={{ background: `${meta.color}18` }}>
                <meta.icon className="w-2.5 h-2.5" style={{ color: meta.color }} />
              </div>
              <div className="flex-1 p-2 rounded-lg" style={{ background: BG_ALT, border: `1px solid ${BORDER_SOFT}` }}>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-bold" style={{ color: meta.color }}>{evt.label}</span>
                  <span className="text-[10px] ml-auto" style={{ fontFamily: MONO, color: SLATE_LIGHT }}>{evt.time}</span>
                </div>
                <div className="flex items-center gap-2 text-[10px] mt-0.5" style={{ color: SLATE_MID }}>
                  <span>by {evt.actor}</span>
                  {evt.claim && <span className="px-1 py-0.5 rounded font-bold" style={{ fontFamily: MONO, background: `${meta.color}1a`, color: meta.color }}>{evt.claim}</span>}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function StageMeasurePreview() {
  const rows = [
    { label: 'Revenue growth vs. baseline', status: 'On target', color: C.green },
    { label: 'Operating cost reduction', status: 'Below target', color: C.amber },
    { label: 'Customer retention benefit', status: 'Not yet measured', color: C.slate },
  ];
  return (
    <div style={{ animation: 'tabFade 0.3s ease' }}>
      <div className="p-3.5 rounded-lg mb-3" style={{ background: BG_ALT, border: `1px solid ${BORDER_SOFT}` }}>
        <p className="text-[10px] font-bold uppercase mb-2" style={{ color: SLATE_LIGHT, letterSpacing: '0.08em' }}>Outcome Review · DEC-024</p>
        <div className="space-y-2">
          {rows.map((r) => (
            <div key={r.label} className="flex items-center justify-between text-xs">
              <span style={{ color: SLATE }}>{r.label}</span>
              <Pill label={r.status} color={r.color} />
            </div>
          ))}
        </div>
      </div>
      <p className="text-[11px] leading-relaxed" style={{ color: SLATE_MID }}>Committed outcomes are measured against baselines and success metrics — underperformance is distinguished from results that are simply not yet measured.</p>
    </div>
  );
}

function StageLearnPreview() {
  const insights = [
    { label: 'Bias Fingerprint', value: 'Optimism bias in growth assumptions' },
    { label: 'Blind Spot Intelligence', value: 'Operational costs reviewed late' },
    { label: 'Decision Velocity', value: 'Avg. 12 days authorization cycle' },
    { label: 'Recurring Themes', value: 'Currency exposure in expansions' },
  ];
  return (
    <div style={{ animation: 'tabFade 0.3s ease' }}>
      <div className="p-3.5 rounded-lg" style={{ background: BG_ALT, border: `1px solid ${BORDER_SOFT}` }}>
        <p className="text-[10px] font-bold uppercase mb-2" style={{ color: SLATE_LIGHT, letterSpacing: '0.08em' }}>Institutional Intelligence</p>
        <div className="space-y-2.5">
          {insights.map((it) => (
            <div key={it.label}>
              <p className="text-[11px] font-bold" style={{ color: INK }}>{it.label}</p>
              <p className="text-[11px]" style={{ color: SLATE }}>{it.value}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

const STAGE_PREVIEWS: Record<StageKey, { label: string; component: React.ReactNode }> = {
  0: { label: 'Deliberation · Evidence · Perspectives', component: <StageDefinePreview /> },
  1: { label: 'Decision Policies · Requirements', component: <StageEvidencePreview /> },
  2: { label: 'Human Authorization · Approvals', component: <StageAnalyzePreview /> },
  3: { label: 'Decision Trail · Revisions · Snapshots', component: <StagePreservePreview /> },
  4: { label: 'Outcome Measurement · Benefits Realization', component: <StageMeasurePreview /> },
  5: { label: 'Institutional Intelligence · Patterns', component: <StageLearnPreview /> },
};

// ─── Workflow section ────────────────────────────────────────────────────────

function WorkflowSection() {
  const [activeStage, setActiveStage] = useState<StageKey>(0);

  return (
    <section id="workflow" style={{ background: BG_ALT, borderTop: `1px solid ${BORDER}`, borderBottom: `1px solid ${BORDER}` }} className="py-20 sm:py-28">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <RevealSection>
          <div className="text-center mb-14">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] mb-3" style={{ color: BLUE }}>
              The Decision Lifecycle
            </p>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight mb-4" style={{ color: INK }}>
              From intelligence to institutional accountability.
            </h2>
            <p className="text-base max-w-xl mx-auto" style={{ color: SLATE }}>
              Every consequential decision moves through six governed stages — from structured deliberation to lasting institutional learning.
            </p>
          </div>
        </RevealSection>

        <div className="grid lg:grid-cols-2 gap-8 lg:gap-12 items-start">
          {/* Left: workflow steps */}
          <div className="flex flex-col gap-3">
            {LIFECYCLE_STAGES.map((step, i) => {
  const idx = i as StageKey;
  const isActive = activeStage === idx;
  return (
    <RevealSection key={step.num} delay={i * 80}>
      <button
        onClick={() => setActiveStage(idx)}
        className="w-full text-left flex gap-4 p-4 rounded-xl transition-all duration-200"
        style={{
          background: isActive ? WHITE : 'transparent',
          border: `1px solid ${isActive ? BLUE : BORDER_SOFT}`,
          boxShadow: isActive ? '0 4px 16px rgba(37,99,235,0.10)' : 'none',
        }}
      >
        <div className="flex-shrink-0 w-12 h-12 rounded-lg flex items-center justify-center transition-colors" style={{ background: isActive ? C.blueBg : BG_ALT, border: `1px solid ${isActive ? BLUE : BORDER}` }}>
          <step.icon className="w-5 h-5" style={{ color: isActive ? BLUE : SLATE_LIGHT }} />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-[10px] font-bold tracking-wider" style={{ color: SLATE_LIGHT }}>{step.num}</span>
            {isActive && <span className="w-1.5 h-1.5 rounded-full" style={{ background: BLUE }} />}
          </div>
          <h3 className="text-base font-bold mb-1 flex items-center gap-2" style={{ color: INK }}>{step.title}{step.upcoming && <UpcomingBadge small />}</h3>
          <p className="text-sm leading-relaxed" style={{ color: SLATE }}>{step.body}</p>
        </div>
      </button>
    </RevealSection>
  );
})}
          </div>

          {/* Right: stage preview */}
          <div className="lg:sticky lg:top-20">
            <PreviewFrame label={STAGE_PREVIEWS[activeStage].label}>
              {STAGE_PREVIEWS[activeStage].component}
            </PreviewFrame>
          </div>
        </div>

        <RevealSection delay={200}>
          <div className="text-center mt-12">
            <a
              {...DEMO_LINK_PROPS}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-lg text-white font-semibold text-sm transition-all duration-200 hover:-translate-y-0.5"
              style={{ background: BLUE, boxShadow: '0 4px 14px rgba(37,99,235,0.25)' }}
            >
              Book a Demo
              <ArrowRight className="w-4 h-4" />
            </a>
          </div>
        </RevealSection>
      </div>
    </section>
  );
}

// ─── Capabilities ────────────────────────────────────────────────────────────

function CapabilitiesSection() {
  return (
    <section id="product-in-action" style={{ background: WHITE }} className="py-20 sm:py-28">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <RevealSection>
          <div className="text-center mb-14">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] mb-3" style={{ color: BLUE }}>
              Strategic Pillars
            </p>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight mb-4" style={{ color: INK }}>
              Six pillars of enterprise decision governance.
            </h2>
            <p className="text-base max-w-xl mx-auto" style={{ color: SLATE }}>
              Each pillar strengthens one link in the chain from intelligence to institutional accountability — personal insight and organizational governance working as one system.
            </p>
          </div>
        </RevealSection>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {PILLARS.map((cap, i) => {
            const accents = [
              { bg: C.blueBg, color: C.blue },
              { bg: C.greenBg, color: C.green },
              { bg: C.amberBg, color: C.amber },
              { bg: C.cyanBg, color: C.cyan },
            ];
            const a = accents[i % accents.length];
            return (
            <RevealSection key={cap.title} delay={i * 80}>
              <div className="h-full p-7 rounded-xl transition-all duration-300 hover:-translate-y-1" style={{ background: WHITE, border: `1px solid ${BORDER}`, boxShadow: '0 1px 3px rgba(15,23,42,0.04)' }}>
                <div className="w-11 h-11 rounded-lg flex items-center justify-center mb-5" style={{ background: a.bg }}>
                  <cap.icon className="w-5 h-5" style={{ color: a.color }} />
                </div>
                <h3 className="text-lg font-bold mb-3" style={{ color: INK }}>{cap.title}</h3>
                <p className="text-sm leading-relaxed mb-4" style={{ color: SLATE }}>{cap.body}</p>
                <div className="flex flex-wrap gap-2">
                  {cap.points.map((pt) => (
                    <span key={pt} className="text-xs font-medium px-2.5 py-1 rounded-md" style={{ background: BG_ALT, color: SLATE_MID, border: `1px solid ${BORDER_SOFT}` }}>
                      {pt}
                    </span>
                  ))}
                </div>
              </div>
            </RevealSection>
          );
          })}
        </div>
      </div>
    </section>
  );
}

// ─── Use cases ───────────────────────────────────────────────────────────────

function UseCasesSection() {
  return (
    <section id="use-cases" style={{ background: BG_ALT, borderTop: `1px solid ${BORDER}`, borderBottom: `1px solid ${BORDER}` }} className="py-20 sm:py-28">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
        <RevealSection>
          <div className="text-center mb-14">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] mb-3" style={{ color: BLUE }}>
              Enterprise Use Cases
            </p>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight mb-4" style={{ color: INK }}>
              Built for organizations where decisions have consequences.
            </h2>
            <p className="text-base max-w-xl mx-auto" style={{ color: SLATE }}>
              Poddle AI brings governance, authorization, and accountability to the decisions that shape your organization's future.
            </p>
          </div>
        </RevealSection>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {USE_CASES.map((uc, i) => (
            <RevealSection key={uc.title} delay={i * 60}>
              <div className="h-full p-6 rounded-xl transition-all duration-300 hover:-translate-y-1 flex flex-col" style={{ background: WHITE, border: `1px solid ${BORDER}` }}>
                <div className="w-10 h-10 rounded-lg flex items-center justify-center mb-4" style={{ background: C.blueBg }}>
                  <uc.icon className="w-5 h-5" style={{ color: BLUE }} />
                </div>
                <h3 className="text-base font-bold mb-2" style={{ color: INK }}>{uc.title}</h3>
                <p className="text-sm leading-relaxed mb-3" style={{ color: SLATE }}>{uc.body}</p>
                <div className="mt-auto p-3 rounded-lg" style={{ background: BG_ALT, border: `1px solid ${BORDER_SOFT}` }}>
                  <p className="text-[10px] font-bold uppercase mb-1" style={{ color: SLATE_LIGHT, letterSpacing: '0.06em' }}>Example decision</p>
                  <p className="text-xs leading-relaxed font-medium" style={{ color: INK }}>{uc.question}</p>
                </div>
              </div>
            </RevealSection>
          ))}
        </div>
      </div>
    </section>
  );
}

// ─── Upcoming governance ─────────────────────────────────────────────────────

const UPCOMING_GOVERNANCE: { icon: LucideIcon; title: string; body: string }[] = [
  {
    icon: ShieldCheck,
    title: 'Decision Assurance',
    body: 'Continuous governance findings that show where authorized decisions diverge from policy — outstanding requirements, pending approvals, and confirmed exceptions in one operational view.',
  },
  {
    icon: TrendingUp,
    title: 'Decision Exposure Intelligence',
    body: 'Financial and outcome exposure analytics that aggregate committed value by currency, authorization state, and measured results — so oversight teams see where decisions carry risk.',
  },
];

function UpcomingGovernanceSection() {
  return (
    <section style={{ background: WHITE }} className="py-20 sm:py-28">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
        <RevealSection>
          <div className="text-center mb-14">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] mb-3" style={{ color: BLUE }}>
              Active Institutional Oversight
            </p>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight mb-4" style={{ color: INK }}>
              Move from passive records to active institutional oversight.
            </h2>
            <p className="text-base max-w-xl mx-auto" style={{ color: SLATE }}>
              Governance today answers what was decided. The next step answers what needs attention now — surfacing governance gaps and institutional exposure as they emerge.
            </p>
          </div>
        </RevealSection>

        <div className="grid sm:grid-cols-2 gap-5">
          {UPCOMING_GOVERNANCE.map((cap, i) => (
            <RevealSection key={cap.title} delay={i * 80}>
              <div className="h-full p-7 rounded-xl" style={{ background: BG_ALT, border: `1px solid ${BORDER}` }}>
                <div className="flex items-center justify-between mb-5">
                  <div className="w-11 h-11 rounded-lg flex items-center justify-center" style={{ background: C.blueBg }}>
                    <cap.icon className="w-5 h-5" style={{ color: BLUE }} />
                  </div>
                  <UpcomingBadge />
                </div>
                <h3 className="text-lg font-bold mb-3" style={{ color: INK }}>{cap.title}</h3>
                <p className="text-sm leading-relaxed" style={{ color: SLATE }}>{cap.body}</p>
              </div>
            </RevealSection>
          ))}
        </div>

        <RevealSection delay={160}>
          <p className="text-xs text-center mt-6" style={{ color: SLATE_MID }}>
            Both capabilities are in active development and are not yet available in the platform. They will be released once validated.
          </p>
        </RevealSection>
      </div>
    </section>
  );
}

// ─── Reporting ───────────────────────────────────────────────────────────────

const REPORTING_DOCS: { icon: LucideIcon; title: string; body: string }[] = [
  { icon: FileText, title: 'Executive Decision Brief', body: 'A synthesized brief that distills the deliberation, evidence, and risks behind a decision into an executive-ready summary.' },
  { icon: ClipboardList, title: 'Board Brief', body: 'A governance-oriented export from the War Room that gives boards the record of what was debated, challenged, and decided.' },
  { icon: FileText, title: 'Decision Record PDF', body: 'The formal decision record — question, context, evidence, ownership, and authorization — exported as a versioned PDF.' },
  { icon: BarChart3, title: 'Organizational Governance Report', body: 'An organization-level report on governance activity, ownership, and decision patterns for oversight teams.' },
  { icon: GitBranch, title: 'Decision Trail Documentation', body: 'The complete trail of evidence changes, challenges, analyses, and approvals that led to the decision.' },
  { icon: MessageSquare, title: 'Deliberation Transcripts', body: 'The full transcript of the deliberation — including dissenting perspectives and how challenges were resolved.' },
];

function ReportingSection() {
  return (
    <section style={{ background: BG_ALT, borderTop: `1px solid ${BORDER}`, borderBottom: `1px solid ${BORDER}` }} className="py-20 sm:py-28">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
        <RevealSection>
          <div className="text-center mb-14">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] mb-3" style={{ color: BLUE }}>
              Executive Reporting
            </p>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight mb-4" style={{ color: INK }}>
              From complex deliberation to executive-ready documentation.
            </h2>
            <p className="text-base max-w-xl mx-auto" style={{ color: SLATE }}>
              Every record in Poddle AI can be exported into the formats boards, executives, and oversight teams already read.
            </p>
          </div>
        </RevealSection>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {REPORTING_DOCS.map((doc, i) => (
            <RevealSection key={doc.title} delay={i * 60}>
              <div className="h-full p-6 rounded-xl" style={{ background: WHITE, border: `1px solid ${BORDER}` }}>
                <div className="w-10 h-10 rounded-lg flex items-center justify-center mb-4" style={{ background: C.blueBg }}>
                  <doc.icon className="w-5 h-5" style={{ color: BLUE }} />
                </div>
                <h3 className="text-base font-bold mb-2" style={{ color: INK }}>{doc.title}</h3>
                <p className="text-sm leading-relaxed" style={{ color: SLATE }}>{doc.body}</p>
              </div>
            </RevealSection>
          ))}
        </div>
      </div>
    </section>
  );
}

// ─── Enterprise AI accountability ────────────────────────────────────────────

function AccountabilitySection() {
  return (
    <section style={{ background: INK }} className="py-20 sm:py-28">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
        <RevealSection>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] mb-4" style={{ color: '#60a5fa' }}>
            Enterprise AI Accountability
          </p>
          <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight leading-[1.15] mb-6" style={{ color: WHITE }}>
            AI intelligence. Human authority.<br />Institutional accountability.
          </h2>
          <p className="text-base sm:text-lg leading-8 mb-6 max-w-2xl mx-auto" style={{ color: '#94a3b8' }}>
            Poddle AI does not intercept or control external AI systems. Instead, it governs the decisions that AI and human intelligence produce together: AI agents deliberate and analyze, accountable people authorize, and the platform preserves the evidence, policies, and approvals behind every outcome.
          </p>
          <p className="text-sm sm:text-base leading-7 max-w-2xl mx-auto font-medium" style={{ color: '#e2e8f0' }}>
            Our mission is to build the accountability layer for enterprise AI and organizational decision-making — so that the more intelligent organizations become, the more accountable their decisions are.
          </p>
        </RevealSection>
      </div>
    </section>
  );
}

// ─── Security ────────────────────────────────────────────────────────────────

function SecuritySection({ onNavigate }: { onNavigate: (p: string) => void }) {
  return (
    <section style={{ background: WHITE }} className="py-20 sm:py-28">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
        <RevealSection>
          <div className="text-center mb-14">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] mb-3" style={{ color: BLUE }}>
              Security & Trust
            </p>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight mb-4" style={{ color: INK }}>
              Designed for institutional trust.
            </h2>
            <p className="text-base max-w-xl mx-auto" style={{ color: SLATE }}>
              Access controls, version-bound records, and traceable governance activity — designed for organizations that must stand behind their decisions.
            </p>
          </div>
        </RevealSection>

        <div className="grid sm:grid-cols-2 gap-4 mb-10">
          {SECURITY_FEATURES.map((feat, i) => (
            <RevealSection key={feat.title} delay={i * 80}>
              <div className="flex gap-4 p-5 rounded-xl" style={{ background: BG_ALT, border: `1px solid ${BORDER_SOFT}` }}>
                <div className="flex-shrink-0 w-10 h-10 rounded-lg flex items-center justify-center" style={{ background: C.blueBg }}>
                  <feat.icon className="w-5 h-5" style={{ color: BLUE }} />
                </div>
                <div>
                  <h3 className="text-base font-bold mb-2" style={{ color: INK }}>{feat.title}</h3>
                  <p className="text-sm leading-relaxed" style={{ color: SLATE }}>{feat.body}</p>
                </div>
              </div>
            </RevealSection>
          ))}
        </div>

        <RevealSection delay={200}>
          <div className="flex items-center justify-center gap-5 flex-wrap">
            <button onClick={() => onNavigate('privacy')} className="text-sm font-medium hover:underline" style={{ color: BLUE }}>Privacy Policy</button>
            <span style={{ color: BORDER }}>·</span>
            <button onClick={() => onNavigate('terms')} className="text-sm font-medium hover:underline" style={{ color: BLUE }}>Terms of Service</button>
            <span style={{ color: BORDER }}>·</span>
            <button onClick={() => onNavigate('subprocessors')} className="text-sm font-medium hover:underline" style={{ color: BLUE }}>Sub-processors</button>
          </div>
        </RevealSection>
      </div>
    </section>
  );
}

// ─── Final CTA ───────────────────────────────────────────────────────────────

function FinalCTA({ onNavigate }: { onNavigate: (p: string) => void }) {
  return (
    <section style={{ background: `linear-gradient(180deg, ${WHITE} 0%, ${BG_ALT} 100%)`, borderTop: `1px solid ${BORDER}` }} className="py-24">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
        <RevealSection>
          <h2 className="text-3xl sm:text-4xl font-bold tracking-tight mb-5" style={{ color: INK }}>
            Make every consequential decision accountable.
          </h2>
          <p className="text-base leading-relaxed mb-10 max-w-lg mx-auto" style={{ color: SLATE }}>
            Govern decisions before they become liabilities — with intelligent deliberation, human authorization, and outcome accountability in one platform.
          </p>

          <div className="flex flex-col sm:flex-row gap-3 justify-center mb-8">
            <a
              {...DEMO_LINK_PROPS}
              className="flex items-center justify-center gap-2 px-7 py-3.5 rounded-lg text-white font-semibold text-sm transition-all duration-200 hover:-translate-y-0.5"
              style={{ background: BLUE, boxShadow: '0 4px 14px rgba(37,99,235,0.25)' }}
            >
              Book a Demo
              <ArrowRight className="w-4 h-4" />
            </a>
            <button
              onClick={() => onNavigate('pricing')}
              className="flex items-center justify-center gap-2 px-7 py-3.5 rounded-lg font-semibold text-sm transition-all duration-200 hover:bg-slate-50"
              style={{ color: INK, border: `1px solid ${BORDER}` }}
            >
              Request a Pilot
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center justify-center gap-5 flex-wrap text-xs" style={{ color: SLATE_MID }}>
            <div className="flex items-center gap-1.5"><CheckCircle className="w-3.5 h-3.5" style={{ color: '#16a34a' }} />Enterprise licensing</div>
            <div className="flex items-center gap-1.5"><CheckCircle className="w-3.5 h-3.5" style={{ color: '#16a34a' }} />Authorized pilot programmes</div>
            <div className="flex items-center gap-1.5"><CheckCircle className="w-3.5 h-3.5" style={{ color: '#16a34a' }} />30-minute demo, no commitment</div>
          </div>
        </RevealSection>
      </div>
    </section>
  );
}

// ─── Footer ──────────────────────────────────────────────────────────────────

function Footer({ onNavigate }: { onNavigate: (p: string) => void }) {
  return (
    <footer style={{ background: INK }} className="py-14">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-8 mb-10">
          <div className="lg:col-span-1">
            <p className="text-sm leading-relaxed max-w-xs" style={{ color: '#94a3b8' }}>
              Enterprise Decision Governance Infrastructure — governing consequential decisions from deliberation to outcome accountability.
            </p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider mb-4" style={{ color: '#64748b' }}>Platform</p>
            <div className="flex flex-col gap-2.5">
              <a href="#product-in-action" className="text-sm transition-colors hover:text-white" style={{ color: '#94a3b8' }}>Platform</a>
              <a href="#workflow" className="text-sm transition-colors hover:text-white" style={{ color: '#94a3b8' }}>How It Works</a>
              <button onClick={() => onNavigate('pricing')} className="text-sm transition-colors hover:text-white text-left" style={{ color: '#94a3b8' }}>Pricing</button>
            </div>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider mb-4" style={{ color: '#64748b' }}>Company</p>
            <div className="flex flex-col gap-2.5">
              <button onClick={() => onNavigate('team')} className="text-sm transition-colors hover:text-white text-left" style={{ color: '#94a3b8' }}>Team</button>
              <button onClick={() => onNavigate('about')} className="text-sm transition-colors hover:text-white text-left" style={{ color: '#94a3b8' }}>About</button>
              <button onClick={() => onNavigate('advisory')} className="text-sm transition-colors hover:text-white text-left" style={{ color: '#94a3b8' }}>Advisory</button>
              <button onClick={() => onNavigate('blog')} className="text-sm transition-colors hover:text-white text-left" style={{ color: '#94a3b8' }}>Blog</button>
              <a href="/enterprise" className="text-sm transition-colors hover:text-white" style={{ color: '#94a3b8' }}>Enterprise solutions</a>
              <a href="/decision-governance" className="text-sm transition-colors hover:text-white" style={{ color: '#94a3b8' }}>Decision governance</a>
                <a href="/knowledge" className="hover:underline">Knowledge Centre</a>
              <a href="/contact" className="text-sm transition-colors hover:text-white" style={{ color: '#94a3b8' }}>Contact Us</a>
              <a {...DEMO_LINK_PROPS} className="text-sm transition-colors hover:text-white" style={{ color: '#94a3b8' }}>Book a Demo</a>
            </div>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider mb-4" style={{ color: '#64748b' }}>Legal</p>
            <div className="flex flex-col gap-2.5">
              <button onClick={() => onNavigate('privacy')} className="text-sm transition-colors hover:text-white text-left" style={{ color: '#94a3b8' }}>Privacy Policy</button>
              <button onClick={() => onNavigate('terms')} className="text-sm transition-colors hover:text-white text-left" style={{ color: '#94a3b8' }}>Terms of Service</button>
              <button onClick={() => onNavigate('subprocessors')} className="text-sm transition-colors hover:text-white text-left" style={{ color: '#94a3b8' }}>Sub-processors</button>
            </div>
          </div>
        </div>
        <div className="pt-8 flex flex-col sm:flex-row items-center justify-between gap-4" style={{ borderTop: '1px solid rgba(255,255,255,0.08)' }}>
          <span className="text-xs" style={{ color: '#64748b' }}>&copy; 2026 Poddle, Inc.</span>
          <div className="flex items-center gap-1.5 text-xs" style={{ color: '#64748b' }}>
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Privacy-conscious data processing</span>
          </div>
        </div>
      </div>
    </footer>
  );
}

// ─── Main component ──────────────────────────────────────────────────────────

export default function GuestHome({ onNavigate }: GuestHomeProps) {
  return (
    <div className="min-h-screen" style={{ background: WHITE }}>
      <HeroSection />
      <TrustedBySection />
      <ProblemSection />
      <WorkflowSection />
      <CapabilitiesSection />
      <UpcomingGovernanceSection />
      <DecisionReplaySection />
      <UseCasesSection />
      <ReportingSection />
      <AccountabilitySection />
      <SecuritySection onNavigate={onNavigate} />
      <FinalCTA onNavigate={onNavigate} />
      <Footer onNavigate={onNavigate} />

      {/* Tab fade animation */}
      <style>{`
        @keyframes tabFade {
          from { opacity: 0; transform: translateY(6px); }
          to { opacity: 1; transform: translateY(0); }
        }
      `}</style>
    </div>
  );
}

// ─── Team Section (used by Team page) ────────────────────────────────────────

export function TeamSection() {
  const members = [
    {
      name: 'Oludotun Akinbobola',
      role: 'Founder, Poddle AI',
      photo: '/images/team/headshot2.png',
      bio: `Oludotun Akinbobola is a technology entrepreneur, product leader, and digital transformation professional focused on building intelligent systems that improve how organizations make decisions, manage uncertainty, and navigate complex challenges.\n\nHe is the Founder of Poddle AI, an AI-powered decision governance platform designed to help organizations evaluate consequential decisions, distinguish verified facts from assumptions, identify risks and conflicting evidence, and maintain transparent, traceable records of their decision-making processes. By combining multi-agent intelligence, evidence verification, and decision accountability, Poddle AI aims to make organizational decisions more rigorous, defensible, and auditable.\n\nWith eight years of experience spanning technology, Agile delivery, product development, and digital transformation, Oludotun has worked across aviation software, insurance, and digital technology. He also develops technology-driven solutions addressing broader organizational and societal challenges.\n\nOludotun holds a master's degree from TU Bergakademie Freiberg and has completed executive education programmes at London Business School, MIT Sloan School of Management, and Cambridge Judge Business School. He previously co-founded Teamplana, a SaaS project management platform.\n\nHis work reflects a broader commitment to applying emerging technologies to strengthen institutional decision-making, organizational effectiveness, and digital transformation.`,
    },
  ];

  return (
    <section className="py-24" style={{ background: '#ffffff' }}>
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
        <RevealSection>
          <div className="text-center mb-14">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] mb-3" style={{ color: 'var(--signal)' }}>
              The team
            </p>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight mb-4" style={{ color: '#0f172a' }}>
              Built by people who live the problem.
            </h2>
            <p className="text-base max-w-xl mx-auto" style={{ color: '#64748b' }}>
              The minds behind Poddle AI, shaping decision intelligence for teams.
            </p>
          </div>

          <div className="flex flex-wrap justify-center gap-8">
            {members.map((m) => (
              <div
                key={m.name}
                className="group flex flex-col sm:flex-row sm:items-start w-full sm:max-w-3xl p-8 sm:p-10 rounded-3xl transition-all duration-300 hover:-translate-y-1"
                style={{ background: '#f8fafc', border: '1px solid #e2e8f0' }}
              >
                <div className="flex flex-col items-center sm:items-start sm:w-56 shrink-0 sm:pr-8 mb-6 sm:mb-0">
                  <div className="relative w-32 h-32 mb-5 rounded-full overflow-hidden" style={{ boxShadow: '0 8px 24px rgba(15,23,42,0.12)' }}>
                    <img src={m.photo} alt={m.name} className="w-full h-full object-cover" />
                  </div>
                  <h3 className="text-lg font-bold mb-1 text-center sm:text-left" style={{ color: '#0f172a' }}>{m.name}</h3>
                  <p className="text-sm font-medium text-center sm:text-left" style={{ color: 'var(--app-text-muted)' }}>{m.role}</p>
                </div>
                <div className="flex-1 sm:border-l sm:pl-8 sm:border-slate-200">
                  <p className="text-sm leading-relaxed whitespace-pre-line" style={{ color: '#475569' }}>{m.bio}</p>
                </div>
              </div>
            ))}
          </div>
        </RevealSection>
      </div>
    </section>
  );
}
