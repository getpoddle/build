import { useCallback, useEffect, useState } from 'react';
import { History, Loader2, RefreshCw, ChevronDown, ChevronUp, FileText } from 'lucide-react';
import {
  type ActionItemHistoryRow,
  fetchActionItemHistoryPage,
  historyItemText,
  historyItemPriority,
  historyItemSourceArea,
  historyItemCreatedAt,
} from '../lib/actionItemHistory';

interface ActionItemHistoryProps {
  workspaceId: string;
  isPrivileged: boolean;
}

function formatDate(value: string | null): string {
  if (!value) return '—';
  return new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

// Read-only historical action items superseded by later synthesis runs.
// Available to workspace owners and administrators only.
export default function ActionItemHistory({ workspaceId, isPrivileged }: ActionItemHistoryProps) {
  const [expanded, setExpanded] = useState(false);
  const [rows, setRows] = useState<ActionItemHistoryRow[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadedOnce, setLoadedOnce] = useState(false);

  const loadPage = useCallback(async (before: string | null, append: boolean) => {
    setError(null);
    if (append) setLoadingMore(true); else setLoading(true);
    try {
      const page = await fetchActionItemHistoryPage(workspaceId, before);
      setRows(prev => (append ? [...prev, ...page.rows] : page.rows));
      setCursor(page.nextCursor);
      setHasMore(page.nextCursor !== null);
    } catch {
      setError("Couldn't load history. You may not have permission, or the workspace record is unavailable.");
      setRows([]);
      setHasMore(false);
    } finally {
      setLoading(false);
      setLoadingMore(false);
      setLoadedOnce(true);
    }
  }, [workspaceId]);

  useEffect(() => {
    setRows([]);
    setCursor(null);
    setHasMore(false);
    setLoadedOnce(false);
    setExpanded(false);
  }, [workspaceId]);

  if (!isPrivileged) return null;

  return (
    <div className="bg-[var(--app-surface)] p-4" style={{ border: '1px solid var(--app-border)', borderTop: 'none' }}>
      <button
        type="button"
        className="w-full flex items-center gap-2 text-left"
        onClick={() => {
          const next = !expanded;
          setExpanded(next);
          if (next && !loadedOnce) void loadPage(null, false);
        }}
        aria-expanded={expanded}
      >
        {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        <History className="w-4 h-4" style={{ color: 'var(--agent-strat)' }} />
        <span className="text-sm font-bold" style={{ color: 'var(--app-text-primary)' }}>History</span>
        <span className="text-xs ml-1" style={{ color: 'var(--app-text-muted)' }}>Superseded action items — owners and admins only</span>
      </button>

      {expanded && (
        <div className="mt-3 space-y-2">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-4" style={{ color: 'var(--app-text-secondary)' }}>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span className="text-xs">Loading history…</span>
            </div>
          ) : error ? (
            <div className="flex items-center justify-between gap-2 py-2">
              <p className="text-xs" role="alert" style={{ color: 'var(--negative)' }}>{error}</p>
              <button type="button" className="btn-ghost text-xs" onClick={() => void loadPage(null, false)}>
                <RefreshCw className="w-3.5 h-3.5" /> Retry
              </button>
            </div>
          ) : rows.length === 0 ? (
            <p className="text-xs text-center py-4 italic" style={{ color: 'var(--app-text-muted)' }}>
              No historical action items yet. Items appear here after a synthesis replaces them.
            </p>
          ) : (
            <>
              <ul className="space-y-1.5">
                {rows.map(row => {
                  const priority = historyItemPriority(row);
                  return (
                    <li key={row.id} className="p-2.5" style={{ border: '1px solid var(--app-border)', background: 'var(--app-surface-raised, transparent)' }}>
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs flex-1" style={{ color: 'var(--app-text-primary)' }}>{historyItemText(row)}</p>
                        <span className="text-[10px] uppercase tracking-wide font-bold px-1.5 py-0.5 flex-shrink-0" style={{ background: 'var(--signal-bg)', color: 'var(--signal)' }}>
                          {priority}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px]" style={{ color: 'var(--app-text-muted)' }}>
                        {historyItemSourceArea(row) && <span>{historyItemSourceArea(row)}</span>}
                        <span>Created {formatDate(historyItemCreatedAt(row))}</span>
                        <span>Superseded {formatDate(row.superseded_at)}</span>
                        {row.synthesis_run_id && (
                          <span className="inline-flex items-center gap-1">
                            <FileText className="w-3 h-3" />
                            Synthesis ref {row.synthesis_run_id.slice(0, 8)}
                          </span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
              {hasMore && (
                <button
                  type="button"
                  className="btn-secondary text-xs w-full disabled:opacity-50"
                  disabled={loadingMore}
                  onClick={() => void loadPage(cursor, true)}
                >
                  {loadingMore ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                  Load more
                </button>
              )}
            </>
          )}
          <p className="text-[11px]" style={{ color: 'var(--app-text-muted)' }}>
            Historical items are read-only and kept separately from current recommendations.
          </p>
        </div>
      )}
    </div>
  );
}
