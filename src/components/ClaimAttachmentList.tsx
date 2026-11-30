import { useCallback, useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { logFileAccess } from '../lib/fileAccessAudit';
import { gatewayDownload } from '../lib/fileGateway';

type Attachment = { id: string; original_name: string; size_bytes: number; storage_path: string; uploaded_at: string };

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.ceil(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Read-only list of files attached to an evidence claim, served through the gateway. */
export default function ClaimAttachmentList({ workspaceId, claimId }: { workspaceId: string; claimId: string }) {
  const [files, setFiles] = useState<Attachment[]>([]);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data: links, error: linkError } = await supabase
      .from('decision_claim_evidence')
      .select('evidence_file_id')
      .eq('claim_id', claimId);
    if (linkError) { setError('Attachments could not be loaded.'); return; }
    const ids = (links ?? []).map(x => x.evidence_file_id);
    if (!ids.length) { setFiles([]); return; }
    const { data, error: fileError } = await supabase
      .from('decision_evidence_files')
      .select('id,original_name,size_bytes,storage_path,uploaded_at')
      .in('id', ids)
      .order('uploaded_at', { ascending: false });
    if (fileError) { setError('Attachments could not be loaded.'); return; }
    setFiles(data ?? []);
  }, [claimId]);

  useEffect(() => { void load(); }, [load]);

  async function download(file: Attachment) {
    setError('');
    setBusyId(file.id);
    try {
      const blob = await gatewayDownload('decision-evidence', file.storage_path, workspaceId, file.id);
      void logFileAccess({ bucket: 'decision-evidence', action: 'download_authorized', authorizationOutcome: 'allowed', workspaceId, resourceId: file.id, details: { source: 'claim_attachment_list', file_name: file.original_name } });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = file.original_name;
      document.body.appendChild(a); a.click(); a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch {
      void logFileAccess({ bucket: 'decision-evidence', action: 'access_denied', authorizationOutcome: 'denied', workspaceId, resourceId: file.id, details: { error: 'gateway_download_failed' } });
      setError('Unable to download this attachment.');
    } finally {
      setBusyId(null);
    }
  }

  if (files.length === 0 && !error) return null;

  return <div>
    <p className="text-[10px] font-bold uppercase mb-1" style={{ color: 'var(--app-text-muted)', letterSpacing: '0.08em' }}>Attachments</p>
    <div className="space-y-1">
      {files.map(file => (
        <div key={file.id} className="flex items-center justify-between gap-2">
          <span className="min-w-0 truncate" style={{ color: 'var(--app-text-secondary)' }} title={file.original_name}>
            {file.original_name} · {formatSize(file.size_bytes)} · {new Date(file.uploaded_at).toLocaleDateString()}
          </span>
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); void download(file); }}
            disabled={busyId === file.id}
            className="flex items-center gap-1 flex-shrink-0 text-xs font-semibold px-2 py-1 disabled:opacity-50"
            style={{ border: '1px solid var(--app-border)', color: 'var(--app-text-primary)' }}
          >
            <Download className="w-3 h-3" />
            {busyId === file.id ? 'Downloading…' : 'Download'}
          </button>
        </div>
      ))}
    </div>
    {error && <p role="alert" className="text-xs" style={{ color: '#dc2626' }}>{error}</p>}
  </div>;
}
