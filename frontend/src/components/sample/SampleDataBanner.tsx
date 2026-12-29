import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FlaskConical, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { sampleDataApi } from '../../api/sampleData';
import { apiErrorMessage } from '../../lib/apiError';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';

/**
 * Lets someone explore every screen with ready-made example data that belongs to their own account only.
 * Shows nothing at all unless the server has the feature switched on (ENABLE_SAMPLE_DATA), and the invitation is only
 * shown to someone with no leads yet, so a person working with real data is never nagged.
 */
export const SampleDataBanner = ({ leadTotal }: { leadTotal: number | undefined }) => {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const status = useQuery({ queryKey: ['sample-data'], queryFn: sampleDataApi.status, retry: false });
  const enabled = status.data?.data?.enabled === true;
  const loaded = status.data?.data?.loaded ?? 0;

  // Every screen shows data derived from leads, so after either change everything is refetched.
  const refresh = () => queryClient.invalidateQueries();
  const load = useMutation({
    mutationFn: sampleDataApi.load,
    onSuccess: () => { toast.success('Sample data loaded. Have a look around.'); void refresh(); },
    onError: (e) => toast.error(apiErrorMessage(e, 'Something went wrong. Please try again.')),
  });
  const remove = useMutation({
    mutationFn: sampleDataApi.remove,
    onSuccess: () => { setConfirming(false); toast.success('Sample data removed.'); void refresh(); },
    onError: (e) => { setConfirming(false); toast.error(apiErrorMessage(e, 'Something went wrong. Please try again.')); },
  });

  if (!enabled) return null;

  if (loaded > 0) {
    return (
      <>
        <div className="flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3 bg-sky-50 dark:bg-sky-900/20 text-sky-900 dark:text-sky-200" data-testid="sample-loaded">
          <FlaskConical className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
          <span className="text-sm">You are looking at <strong>sample data</strong> ({loaded} example leads). It is only in your account.</span>
          <button type="button" onClick={() => setConfirming(true)} className="ml-auto inline-flex items-center gap-1.5 text-sm font-medium underline" data-testid="sample-remove">
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" /> Remove sample data
          </button>
        </div>
        <Modal isOpen={confirming} onClose={() => setConfirming(false)} title="Remove sample data?" size="sm">
          <p className="text-sm mb-5" style={{ color: 'var(--text-secondary)' }}>
            This deletes the {loaded} example leads together with their follow-ups and history. Leads you added yourself are not touched.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setConfirming(false)}>Cancel</Button>
            <Button variant="danger" isLoading={remove.isPending} onClick={() => remove.mutate()} data-testid="sample-remove-confirm">Remove sample data</Button>
          </div>
        </Modal>
      </>
    );
  }

  if (leadTotal !== 0) return null; // unknown yet, or they already have their own leads

  return (
    <section className="card p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center gap-4" aria-labelledby="sample-heading" data-testid="sample-invite">
      <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-brand-100 dark:bg-brand-900/30 text-brand-700 dark:text-brand-400 flex-shrink-0">
        <FlaskConical className="w-5 h-5" aria-hidden="true" />
      </div>
      <div className="flex-1">
        <h2 id="sample-heading" className="font-semibold" style={{ color: 'var(--text-primary)' }}>New here? Explore with sample data</h2>
        <p className="text-sm mt-0.5" style={{ color: 'var(--text-secondary)' }}>
          Adds 48 example leads with follow-ups, stage history and lead scores, so you can try the board, dashboard, follow-ups and Copilot.
          It is only in your account, and you can remove it at any time.
        </p>
      </div>
      <Button onClick={() => load.mutate()} isLoading={load.isPending} data-testid="sample-load">Load sample data</Button>
    </section>
  );
};
