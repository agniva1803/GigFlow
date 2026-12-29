import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, X, ShieldCheck, Clock } from 'lucide-react';
import toast from 'react-hot-toast';
import { aiApi } from '../../api/ai';
import { errorText } from '../../lib/aiHistory';
import { Button } from '../ui/Button';

type State = 'pending' | 'approved' | 'rejected' | 'failed';

interface Props {
  id: string;
  summary: string;
  expiresAt: string;
}

/**
 * An AI proposal. Nothing has happened yet: the Copilot can only ask. The
 * summary is composed by the server from validated values, not by the model.
 */
export const ProposalCard = ({ id, summary, expiresAt }: Props) => {
  const qc = useQueryClient();
  const [state, setState] = useState<State>('pending');
  const [error, setError] = useState<string | null>(null);

  const after = () => {
    qc.invalidateQueries({ queryKey: ['ai-pending'] });
    qc.invalidateQueries({ queryKey: ['tasks'] });
    qc.invalidateQueries({ queryKey: ['task-summary'] });
    qc.invalidateQueries({ queryKey: ['lead-tasks'] });
    qc.invalidateQueries({ queryKey: ['lead-score'] });
    qc.invalidateQueries({ queryKey: ['analytics'] });
    qc.invalidateQueries({ queryKey: ['lead-activity'] });
  };

  const approve = useMutation({
    mutationFn: () => aiApi.approve(id),
    onSuccess: () => {
      setState('approved');
      toast.success('Follow-up created');
      after();
    },
    onError: (e) => {
      setState('failed');
      setError(errorText(e));
      after();
    },
  });
  const reject = useMutation({
    mutationFn: () => aiApi.reject(id),
    onSuccess: () => {
      setState('rejected');
      after();
    },
    onError: (e) => {
      setState('failed');
      setError(errorText(e));
      after();
    },
  });

  // Captured once on mount: render must stay pure, and a minute-accurate countdown isn't needed.
  const [mounted] = useState(() => Date.now());
  const mins = Math.max(0, Math.round((new Date(expiresAt).getTime() - mounted) / 60000));
  const busy = approve.isPending || reject.isPending;

  return (
    <div className="rounded-xl border p-3.5" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-secondary)' }} data-testid="proposal">
      <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide mb-1.5" style={{ color: 'var(--text-muted)' }}>
        <ShieldCheck className="w-3.5 h-3.5" />
        Proposed action · needs your approval
      </div>
      <p className="text-sm" style={{ color: 'var(--text-primary)' }}>{summary}</p>

      {state === 'pending' && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => approve.mutate()} isLoading={approve.isPending} disabled={busy}>
            <Check className="w-3.5 h-3.5" /> Approve
          </Button>
          <Button size="sm" variant="secondary" onClick={() => reject.mutate()} isLoading={reject.isPending} disabled={busy}>
            <X className="w-3.5 h-3.5" /> Reject
          </Button>
          <span className="inline-flex items-center gap-1 text-xs" style={{ color: 'var(--text-muted)' }}>
            <Clock className="w-3 h-3" /> expires in ~{mins} min
          </span>
        </div>
      )}
      {state === 'approved' && <p className="mt-2 text-sm font-medium text-emerald-700 dark:text-emerald-400">Approved — the follow-up was created.</p>}
      {state === 'rejected' && <p className="mt-2 text-sm" style={{ color: 'var(--text-muted)' }}>Rejected. Nothing was created.</p>}
      {state === 'failed' && <p className="mt-2 text-sm text-red-600 dark:text-red-400" role="alert">{error}</p>}
    </div>
  );
};
