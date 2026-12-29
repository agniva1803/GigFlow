import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { RotateCcw, Trash2 } from 'lucide-react';
import { leadsApi } from '../api/leads';
import { Button } from '../components/ui/Button';
import { StatusBadge } from '../components/ui/Badge';
import { useAuthStore } from '../store/authStore';
import { canDeleteLead } from '../lib/leadAccess';

export const TrashPage = () => {
  const queryClient = useQueryClient();
  const { user } = useAuthStore();
  const { data, isLoading } = useQuery({ queryKey: ['leads-trash'], queryFn: leadsApi.listTrash });
  const leads = data?.data ?? [];

  const restore = useMutation({
    mutationFn: leadsApi.restoreLead,
    onSuccess: () => {
      toast.success('Lead restored');
      queryClient.invalidateQueries({ queryKey: ['leads-trash'] });
      queryClient.invalidateQueries({ queryKey: ['leads'] });
      queryClient.invalidateQueries({ queryKey: ['lead-stats'] });
      queryClient.invalidateQueries({ queryKey: ['analytics'] });
    },
    onError: () => toast.error('Could not restore the lead'),
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-display font-bold" style={{ color: 'var(--text-primary)' }}>Trash</h1>
        <p className="text-sm mt-0.5" style={{ color: 'var(--text-muted)' }}>
          Deleted leads are kept with their history and can be restored. Their follow-ups are paused until then.
        </p>
      </div>

      {isLoading ? (
        <div className="space-y-2">{Array.from({ length: 3 }).map((_, i) => <div key={i} className="skeleton h-14 w-full" />)}</div>
      ) : leads.length === 0 ? (
        <div className="card py-14 flex flex-col items-center gap-2 text-center">
          <Trash2 className="w-8 h-8" style={{ color: 'var(--text-muted)' }} />
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>The trash is empty.</p>
        </div>
      ) : (
        <ul className="space-y-2">
          {leads.map((lead) => (
            <li key={lead._id} className="card p-3 sm:p-4 flex items-center gap-3 flex-wrap">
              <div className="min-w-0 flex-1">
                <p className="font-medium text-sm truncate" style={{ color: 'var(--text-primary)' }}>{lead.name}</p>
                <p className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>
                  {lead.email}
                  {lead.deletedAt && ` · deleted ${new Date(lead.deletedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`}
                </p>
              </div>
              <StatusBadge status={lead.status} />
              {canDeleteLead(user, lead) && (
                <Button variant="secondary" size="sm" isLoading={restore.isPending && restore.variables === lead._id} onClick={() => restore.mutate(lead._id)}>
                  <RotateCcw className="w-3.5 h-3.5" />
                  Restore
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
