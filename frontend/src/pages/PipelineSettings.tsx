import { useState } from 'react';
import type { FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from 'lucide-react';
import { stagesApi, type StageInput } from '../api/stages';
import { STAGES_KEY, useStages } from '../hooks/useStages';
import { STAGE_COLOR_OPTIONS, STAGE_STYLES } from '../lib/stageStyle';
import { Button } from '../components/ui/Button';
import { Modal } from '../components/ui/Modal';
import type { Stage, StageColor, StageKind } from '../types';

type ApiError = { response?: { data?: { message?: string } } };

const KIND_LABEL: Record<StageKind, string> = { open: 'Open (in progress)', won: 'Won (closed, success)', lost: 'Lost (closed, no deal)' };

const StageForm = ({ stage, onDone }: { stage?: Stage; onDone: () => void }) => {
  const queryClient = useQueryClient();
  const [label, setLabel] = useState(stage?.label ?? '');
  const [color, setColor] = useState<StageColor>(stage?.color ?? 'blue');
  const [kind, setKind] = useState<StageKind>(stage?.kind ?? 'open');
  const [error, setError] = useState('');

  const save = useMutation({
    mutationFn: (data: StageInput) => (stage ? stagesApi.update(stage._id, data) : stagesApi.create(data)),
    onSuccess: () => {
      toast.success(stage ? 'Stage updated' : 'Stage added');
      queryClient.invalidateQueries({ queryKey: STAGES_KEY });
      queryClient.invalidateQueries({ queryKey: ['analytics'] });
      onDone();
    },
    onError: (e: ApiError) => setError(e.response?.data?.message ?? 'Could not save the stage'),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!label.trim()) return setError('Give the stage a name');
    setError('');
    save.mutate({ label: label.trim(), color, kind });
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <label className="label" htmlFor="stage-label">Name</label>
        <input id="stage-label" className="input" value={label} maxLength={30} placeholder="e.g. Proposal sent" onChange={(e) => setLabel(e.target.value)} />
      </div>
      <fieldset>
        <legend className="label">Colour</legend>
        <div className="flex flex-wrap gap-2">
          {STAGE_COLOR_OPTIONS.map((c) => (
            <button
              type="button"
              key={c}
              onClick={() => setColor(c)}
              aria-label={c}
              aria-pressed={color === c}
              className={`w-8 h-8 rounded-full ${STAGE_STYLES[c].dot} ${color === c ? 'ring-2 ring-offset-2 ring-brand-500 dark:ring-offset-slate-900' : ''}`}
            />
          ))}
        </div>
      </fieldset>
      <div>
        <label className="label" htmlFor="stage-kind">Type</label>
        <select id="stage-kind" className="input" value={kind} onChange={(e) => setKind(e.target.value as StageKind)}>
          {(Object.keys(KIND_LABEL) as StageKind[]).map((k) => (
            <option key={k} value={k}>{KIND_LABEL[k]}</option>
          ))}
        </select>
        <p className="text-xs mt-1.5" style={{ color: 'var(--text-muted)' }}>
          Won and Lost stages feed the win-rate numbers on the dashboard.
        </p>
      </div>
      {error && <p className="text-sm text-red-600 dark:text-red-400" role="alert">{error}</p>}
      <div className="flex gap-3">
        <Button type="button" variant="secondary" className="flex-1" onClick={onDone}>Cancel</Button>
        <Button type="submit" className="flex-1" isLoading={save.isPending}>{stage ? 'Save' : 'Add stage'}</Button>
      </div>
    </form>
  );
};

export const PipelineSettingsPage = () => {
  const queryClient = useQueryClient();
  const { stages, isLoading } = useStages();
  const [editing, setEditing] = useState<Stage | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Stage | null>(null);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: STAGES_KEY });
    queryClient.invalidateQueries({ queryKey: ['analytics'] });
  };

  const reorder = useMutation({
    mutationFn: (keys: string[]) => stagesApi.reorder(keys),
    onSuccess: refresh,
    onError: (e: ApiError) => toast.error(e.response?.data?.message ?? 'Could not reorder'),
  });
  const remove = useMutation({
    mutationFn: (s: Stage) => stagesApi.remove(s._id),
    onSuccess: () => {
      toast.success('Stage deleted');
      setDeleting(null);
      refresh();
    },
    onError: (e: ApiError) => {
      // The server refuses to delete a stage that leads still use, and says why.
      toast.error(e.response?.data?.message ?? 'Could not delete the stage');
      setDeleting(null);
    },
  });

  const move = (index: number, dir: -1 | 1) => {
    const keys = stages.map((s) => s.key);
    const j = index + dir;
    if (j < 0 || j >= keys.length) return;
    [keys[index], keys[j]] = [keys[j], keys[index]];
    reorder.mutate(keys);
  };

  return (
    <div className="space-y-6 max-w-2xl">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-display font-bold" style={{ color: 'var(--text-primary)' }}>Pipeline settings</h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--text-muted)' }}>
            The stages leads move through. Changes apply to everyone immediately.
          </p>
        </div>
        <Button onClick={() => setEditing('new')} disabled={stages.length >= 12}>
          <Plus className="w-4 h-4" />
          Add stage
        </Button>
      </div>

      {isLoading ? (
        <div className="space-y-2">{Array.from({ length: 5 }).map((_, i) => <div key={i} className="skeleton h-14 w-full" />)}</div>
      ) : (
        <ol className="space-y-2">
          {stages.map((s, i) => (
            <li key={s._id} className="card p-3 flex items-center gap-3">
              <span className={`w-3 h-3 rounded-full flex-shrink-0 ${STAGE_STYLES[s.color].dot}`} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium truncate" style={{ color: 'var(--text-primary)' }}>{s.label}</p>
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{KIND_LABEL[s.kind]}</p>
              </div>
              <div className="flex items-center gap-0.5">
                <button aria-label={`Move ${s.label} up`} disabled={i === 0 || reorder.isPending} onClick={() => move(i, -1)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30" style={{ color: 'var(--text-secondary)' }}><ArrowUp className="w-4 h-4" /></button>
                <button aria-label={`Move ${s.label} down`} disabled={i === stages.length - 1 || reorder.isPending} onClick={() => move(i, 1)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30" style={{ color: 'var(--text-secondary)' }}><ArrowDown className="w-4 h-4" /></button>
                <button aria-label={`Edit ${s.label}`} onClick={() => setEditing(s)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800" style={{ color: 'var(--text-secondary)' }}><Pencil className="w-4 h-4" /></button>
                <button aria-label={`Delete ${s.label}`} onClick={() => setDeleting(s)} className="p-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 hover:text-red-500" style={{ color: 'var(--text-secondary)' }}><Trash2 className="w-4 h-4" /></button>
              </div>
            </li>
          ))}
        </ol>
      )}

      <Modal isOpen={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Add stage' : 'Edit stage'}>
        {editing !== null && <StageForm stage={editing === 'new' ? undefined : editing} onDone={() => setEditing(null)} />}
      </Modal>

      <Modal isOpen={!!deleting} onClose={() => setDeleting(null)} title="Delete stage" size="sm">
        <div className="space-y-4">
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            Delete “{deleting?.label}”? This only works while no lead (including trashed ones) is in it. Move those leads to another stage first.
          </p>
          <div className="flex gap-3">
            <Button variant="secondary" className="flex-1" onClick={() => setDeleting(null)}>Cancel</Button>
            <Button variant="danger" className="flex-1" isLoading={remove.isPending} onClick={() => deleting && remove.mutate(deleting)}>Delete</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
