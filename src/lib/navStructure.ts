// Single source of truth for the authenticated application shell navigation.
// Every destination maps to an existing route/page — nothing here creates a
// new destination. Items whose backend is not deployed are gated by FLAGS.

import { FLAGS } from './featureFlags';

export interface NavLeaf {
  id: string; // nav id, resolved by resolveNavTarget
  label: string;
}

export interface NavGroup {
  id: string;
  label: string;
  icon: 'layout' | 'lock' | 'book' | 'shield' | 'clipboard' | 'brain' | 'file' | 'settings';
  leaves?: NavLeaf[];
  pageId?: string; // for single links
}

// Pattern Intelligence exists as a panel of the Governance Dashboard;
// the other intelligence surfaces have no deployed backend and stay hidden.
const intelligenceLeaves: NavLeaf[] = [
  { id: 'intelligence-overview', label: 'Intelligence Overview' },
  ...(FLAGS.patternIntelligence ? [{ id: 'pattern-intelligence', label: 'Pattern Intelligence' }] : []),
  ...(FLAGS.decisionInsights ? [{ id: 'decision-insights', label: 'Decision Insights' }] : []),
  ...(FLAGS.outcomeIntelligence ? [{ id: 'outcome-intelligence', label: 'Outcome Intelligence' }] : []),
];

export const NAV_STRUCTURE: NavGroup[] = [
  { id: 'overview', label: 'Overview', icon: 'layout', pageId: 'overview' },
  { id: 'workspaces', label: 'Private Workspaces', icon: 'lock', pageId: 'workspaces' },
  {
    id: 'decisions',
    label: 'Decisions',
    icon: 'book',
    leaves: [
      { id: 'decision-ledger', label: 'Decision Ledger' },
      { id: 'war-room', label: 'War Room' },
      { id: 'quick-analysis', label: 'Quick Analysis' },
      { id: 'decision-map', label: 'Decision Map' },
      { id: 'decision-trail', label: 'Decision Trail' },
    ],
  },
  {
    id: 'governance',
    label: 'Governance',
    icon: 'shield',
    leaves: [
      { id: 'governance-policies', label: 'Decision Policies' },
      { id: 'agent-workforce', label: 'Agent Workforce' },
      ...(FLAGS.authorityGrants ? [{ id: 'delegation-of-authority', label: 'Delegation of Authority' }] : []),
      ...(FLAGS.decisionAssurance ? [{ id: 'decision-assurance', label: 'Decision Assurance' }] : []),
      ...(FLAGS.decisionExposure ? [{ id: 'decision-exposure', label: 'Decision Exposure' }] : []),
    ],
  },
  { id: 'approvals', label: 'Approvals', icon: 'clipboard', pageId: 'my-approvals' },
  ...(intelligenceLeaves.length > 0
    ? [{ id: 'intelligence', label: 'Intelligence', icon: 'brain' as const, leaves: intelligenceLeaves }]
    : []),
  { id: 'reports', label: 'Reports', icon: 'file', pageId: 'reports' },
  { id: 'organization', label: 'Administration', icon: 'settings', pageId: 'organization' },
  { id: 'enterprise-api', label: 'Enterprise API', icon: 'settings', pageId: 'enterprise-api' },
  { id: 'how-poddle-works', label: 'How Poddle Works', icon: 'book' as const, pageId: 'how-poddle-works' },
];

export interface NavTarget {
  page: string;
  idParam?: string;
  initialTab?: string;
  /** nav id to highlight when active (differs from page for merged destinations) */
  activeId: string;
}

/**
 * Resolve a nav id to a real destination. War Room opens the workspace hub's
 * war-room tab for the given workspace; Quick Analysis and the intelligence
 * and reports entries land on existing surfaces (decision map, governance
 * dashboard) rather than inventing new pages.
 */
export function resolveNavTarget(
  id: string,
  primaryWorkspaceId: string | null,
): NavTarget {
  switch (id) {
    case 'overview':
      return { page: 'overview', activeId: 'overview' };
    case 'workspaces':
      return { page: 'workspaces', activeId: 'workspaces' };
    case 'decision-ledger':
      return { page: 'decision-ledger', activeId: 'decision-ledger' };
    case 'decision-map':
      return { page: 'decision-map', activeId: 'decision-map' };
    case 'decision-trail':
      return { page: 'decision-trail', activeId: 'decision-trail' };
    case 'war-room':
      return primaryWorkspaceId
        ? { page: 'workspace-hub', idParam: primaryWorkspaceId, initialTab: 'warroom', activeId: 'war-room' }
        : { page: 'workspaces', activeId: 'war-room' };
    case 'quick-analysis':
      return { page: 'decision-map', activeId: 'quick-analysis' };
    case 'intelligence-overview':
    case 'decision-insights':
    case 'pattern-intelligence':
    case 'outcome-intelligence':
      return { page: 'intelligence', initialTab: id, activeId: id };
    case 'governance-policies':
      return { page: 'governance', activeId: id };
    case 'agent-workforce':
      return { page: 'agent-workforce', activeId: id };
    case 'decision-assurance':
      return { page: 'decision-assurance', activeId: id };
    case 'decision-exposure':
      return { page: 'decision-exposure', activeId: id };
    case 'reports':
      return { page: 'reports', activeId: 'reports' };
    case 'how-poddle-works':
      return { page: 'how-poddle-works', activeId: 'how-poddle-works' };
    case 'delegation-of-authority':
      return { page: 'organization', activeId: 'delegation-of-authority' };
    case 'my-approvals':
      return { page: 'my-approvals', activeId: 'my-approvals' };
    case 'organization':
      return { page: 'organization', activeId: 'organization' };
    default:
      return { page: id, activeId: id };
  }
}
