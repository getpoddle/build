import { supabase } from './supabase';

export interface ActionItemHistoryRow {
  id: string;
  original_item_id: string;
  synthesis_run_id: string | null;
  item_snapshot: {
    text?: unknown;
    priority?: unknown;
    source_area?: unknown;
    created_at?: unknown;
  } | null;
  superseded_at: string;
}

export interface ActionItemHistoryPage {
  rows: ActionItemHistoryRow[];
  nextCursor: string | null;
}

const PAGE_SIZE = 25;

export async function fetchActionItemHistoryPage(workspaceId: string, before: string | null): Promise<ActionItemHistoryPage> {
  const { data, error } = await supabase.rpc('list_workspace_action_item_history', {
    p_workspace: workspaceId,
    p_limit: PAGE_SIZE + 1,
    p_before: before,
  });
  if (error) throw error;
  const rows = (data ?? []) as ActionItemHistoryRow[];
  const hasMore = rows.length > PAGE_SIZE;
  const page = hasMore ? rows.slice(0, PAGE_SIZE) : rows;
  return {
    rows: page,
    nextCursor: hasMore && page.length > 0 ? page[page.length - 1].superseded_at : null,
  };
}

export function historyItemText(row: ActionItemHistoryRow): string {
  const text = row.item_snapshot?.text;
  return typeof text === 'string' && text.trim() ? text : 'Action item (details unavailable)';
}

export function historyItemPriority(row: ActionItemHistoryRow): string {
  const priority = row.item_snapshot?.priority;
  return typeof priority === 'string' && priority.trim() ? priority.toLowerCase() : 'low';
}

export function historyItemSourceArea(row: ActionItemHistoryRow): string | null {
  const sourceArea = row.item_snapshot?.source_area;
  return typeof sourceArea === 'string' && sourceArea.trim() ? sourceArea : null;
}

export function historyItemCreatedAt(row: ActionItemHistoryRow): string | null {
  const createdAt = row.item_snapshot?.created_at;
  return typeof createdAt === 'string' ? createdAt : null;
}
