import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import { useUserWorkspaces } from './useWorkspaceAccess';
import { loadAssuranceDataset, type AssuranceDataset } from '../lib/assurance';

export interface AssuranceOrg {
  id: string;
  name: string;
}

/**
 * Shared loader for Decision Assurance and its verified summaries on the
 * Overview and Intelligence pages: one query key, so every consumer shares a
 * single fetch and the same deterministic calculation.
 */
export function useAssuranceDataset(): {
  orgs: AssuranceOrg[];
  dataset: AssuranceDataset | undefined;
  loading: boolean;
  error: Error | null;
  refetch: () => void;
} {
  const { user } = useAuth();
  const { workspaces } = useUserWorkspaces();

  const orgsQuery = useQuery({
    queryKey: ['user', user?.id, 'assurance-orgs'],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('organization_members')
        .select('organization_id, role, organizations(name)')
        .eq('user_id', user!.id)
        .in('role', ['owner', 'admin']);
      if (error) throw error;
      return (data ?? []).map(
        (r: { organization_id: string; organizations: { name: string } | { name: string }[] | null }) => ({
          id: r.organization_id,
          name:
            (Array.isArray(r.organizations) ? r.organizations[0]?.name : r.organizations?.name) ??
            r.organization_id,
        }),
      ) as AssuranceOrg[];
    },
  });

  const orgs = orgsQuery.data ?? [];
  const datasetQuery = useQuery({
    queryKey: ['user', user?.id, 'decision-assurance'],
    enabled: !!user && !!orgsQuery.data,
    queryFn: () => {
      const orgIds = new Set(orgs.map(o => o.id));
      const monitored = workspaces
        .filter(w => w.source !== 'slack' && !!w.decision_status && !!w.organization_id && orgIds.has(w.organization_id))
        .map(w => ({
          id: w.id,
          name: w.name,
          decision_status: w.decision_status,
          decision_category: w.decision_category,
          organization_id: w.organization_id,
        }));
      return loadAssuranceDataset(monitored, orgs);
    },
  });

  return {
    orgs,
    dataset: datasetQuery.data,
    loading: orgsQuery.isPending || datasetQuery.isPending,
    error: (orgsQuery.error ?? datasetQuery.error) as Error | null,
    refetch: () => { void orgsQuery.refetch(); void datasetQuery.refetch(); },
  };
}
