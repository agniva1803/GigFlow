import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Clock, GripVertical } from 'lucide-react';
import type { ApiResponse, Lead, Stage } from '../../types';
import { leadsApi } from '../../api/leads';
import { useAuthStore } from '../../store/authStore';
import { canEditLead } from '../../lib/leadAccess';
import { STAGE_STYLES, daysSince } from '../../lib/stageStyle';
import { SourceBadge } from '../ui/Badge';

interface KanbanBoardProps {
  leads: Lead[];
  stages: Stage[];
  isLoading: boolean;
  /** True number of leads in each stage on the server (the board only loads a page of each). */
  totals: Record<string, number>;
  /** How many rows each stage's own query returned; lets the count follow a card that is mid-move. */
  ownLoaded: Record<string, number>;
  /** Highest number of cards a column can show; beyond this the table view pages through the rest. */
  columnMax: number;
  limitOf: (stageKey: string) => number;
  onShowMore: (stageKey: string) => void;
  isFetching?: boolean;
}

type LeadsCache = ApiResponse<Lead[]>;

interface CardViewProps {
  lead: Lead;
  stages: Stage[];
  canMove: boolean;
  onMove: (leadId: string, status: string) => void;
  dragging?: boolean;
  isDragging?: boolean;
  setNodeRef?: (el: HTMLElement | null) => void;
  handleProps?: Record<string, unknown>;
}

const CardView = ({ lead, stages, canMove, onMove, dragging, isDragging, setNodeRef, handleProps }: CardViewProps) => {
  const age = daysSince(lead.stageEnteredAt ?? lead.createdAt);
  const assignee = lead.assignedTo && typeof lead.assignedTo === 'object' ? lead.assignedTo.name : null;

  return (
    <div
      ref={setNodeRef}
      data-testid="lead-card"
      className={`card p-3 space-y-2 shadow-sm ${isDragging ? 'opacity-40' : ''} ${dragging ? 'shadow-xl ring-2 ring-brand-500/40' : ''}`}
    >
      <div className="flex items-start gap-2">
        {canMove && (
          <button
            {...handleProps}
            aria-label={`Drag ${lead.name}`}
            className="mt-0.5 p-0.5 rounded cursor-grab active:cursor-grabbing touch-none"
            style={{ color: 'var(--text-muted)' }}
          >
            <GripVertical className="w-4 h-4" />
          </button>
        )}
        <div className="min-w-0 flex-1">
          <Link to={`/leads/${lead._id}`} className="font-medium text-sm hover:underline block truncate" style={{ color: 'var(--text-primary)' }}>
            {lead.name}
          </Link>
          <p className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>{lead.email}</p>
        </div>
      </div>
      <div className="flex items-center justify-between gap-2">
        <SourceBadge source={lead.source} />
        <span
          className={`inline-flex items-center gap-1 text-xs ${age > 14 ? 'text-amber-600 dark:text-amber-400 font-medium' : ''}`}
          style={age > 14 ? undefined : { color: 'var(--text-muted)' }}
          title="Time in this stage"
        >
          <Clock className="w-3 h-3" />
          {age === 0 ? 'today' : `${age}d`}
        </span>
      </div>
      {assignee && <p className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>Assigned: {assignee}</p>}
      {canMove && (
        // Keyboard / screen-reader / small-screen alternative to dragging.
        <select
          aria-label={`Move ${lead.name} to stage`}
          className="input py-1 text-xs"
          value={lead.status}
          onChange={(e) => onMove(lead._id, e.target.value)}
        >
          {!stages.some((s) => s.key === lead.status) && <option value={lead.status}>{lead.status}</option>}
          {stages.map((s) => (
            <option key={s.key} value={s.key}>{s.label}</option>
          ))}
        </select>
      )}
    </div>
  );
};

const LeadCard = (props: Omit<CardViewProps, 'setNodeRef' | 'handleProps' | 'isDragging'>) => {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: props.lead._id, disabled: !props.canMove });
  return <CardView {...props} setNodeRef={setNodeRef} isDragging={isDragging} handleProps={{ ...attributes, ...listeners }} />;
};

const Column = ({ stage, leads, total, canShowMore, atCeiling, onShowMore, busy, stages, canMoveLead, onMove }: {
  stage: Stage;
  leads: Lead[];
  /** True count for this stage (server total, adjusted for a card mid-move). */
  total: number;
  canShowMore: boolean;
  atCeiling: boolean;
  onShowMore: () => void;
  busy: boolean;
  stages: Stage[];
  canMoveLead: (l: Lead) => boolean;
  onMove: (leadId: string, status: string) => void;
}) => {
  const { setNodeRef, isOver } = useDroppable({ id: stage.key });
  const style = STAGE_STYLES[stage.color];
  return (
    <section
      ref={setNodeRef}
      role="group"
      aria-label={`${stage.label} stage`}
      data-testid={`column-${stage.key}`}
      className={`flex-shrink-0 w-72 rounded-2xl border p-2.5 flex flex-col gap-2 transition-colors ${isOver ? `${style.ring} bg-brand-50/50 dark:bg-brand-900/10` : ''}`}
      style={{ backgroundColor: isOver ? undefined : 'var(--bg-tertiary)', borderColor: isOver ? undefined : 'var(--border)' }}
    >
      <header className="flex items-center gap-2 px-1.5 py-1">
        <span className={`w-2.5 h-2.5 rounded-full ${style.dot}`} />
        <h2 className="text-sm font-semibold flex-1 truncate" style={{ color: 'var(--text-primary)', fontFamily: 'inherit' }}>{stage.label}</h2>
        <span
          className="text-xs font-mono px-1.5 py-0.5 rounded-full"
          style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-muted)' }}
          data-testid={`count-${stage.key}`}
          aria-label={`${total} lead${total === 1 ? '' : 's'} in ${stage.label}`}
        >
          {total}
        </span>
      </header>
      <div className="space-y-2 min-h-16">
        {leads.map((lead) => (
          <LeadCard key={lead._id} lead={lead} stages={stages} canMove={canMoveLead(lead)} onMove={onMove} />
        ))}
        {leads.length === 0 && (
          <p className="text-xs text-center py-6 rounded-xl border border-dashed" style={{ color: 'var(--text-muted)', borderColor: 'var(--border-strong)' }}>
            {total === 0 ? 'No leads here. Drop one in, or use a card\'s stage menu.' : 'Loading…'}
          </p>
        )}
        {canShowMore && (
          <button
            type="button"
            onClick={onShowMore}
            disabled={busy}
            data-testid={`more-${stage.key}`}
            className="w-full text-xs py-2 rounded-xl border font-medium hover:bg-white/60 dark:hover:bg-slate-800/60 disabled:opacity-60"
            style={{ borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }}
          >
            {busy ? 'Loading…' : `Show more (${total - leads.length} not shown)`}
          </button>
        )}
        {atCeiling && (
          <p className="text-xs text-center py-1" style={{ color: 'var(--text-muted)' }} role="status">
            Showing {leads.length} of {total}. Use the table view to see the rest.
          </p>
        )}
      </div>
    </section>
  );
};

export const KanbanBoard = ({ leads, stages, isLoading, totals, ownLoaded, columnMax, limitOf, onShowMore, isFetching }: KanbanBoardProps) => {
  const queryClient = useQueryClient();
  const { user } = useAuthStore();
  const [activeId, setActiveId] = useState<string | null>(null);

  // Touch needs a short press so a swipe still scrolls the board; the grip handle gives a precise target.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
    useSensor(KeyboardSensor)
  );

  const move = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => leadsApi.updateLead(id, { status }),
    onMutate: async ({ id, status }) => {
      await queryClient.cancelQueries({ queryKey: ['leads'] });
      const snapshot = queryClient.getQueriesData<LeadsCache>({ queryKey: ['leads'] });
      // Optimistic: the card jumps columns immediately; rolled back below if the server refuses.
      queryClient.setQueriesData<LeadsCache>({ queryKey: ['leads'] }, (old) =>
        old?.data ? { ...old, data: old.data.map((l) => (l._id === id ? { ...l, status, stageEnteredAt: new Date().toISOString() } : l)) } : old
      );
      return { snapshot };
    },
    onError: (err: { response?: { data?: { message?: string } } }, _vars, ctx) => {
      ctx?.snapshot.forEach(([key, data]) => queryClient.setQueryData(key, data));
      toast.error(err.response?.data?.message ?? 'Could not move the lead');
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['leads'] });
      queryClient.invalidateQueries({ queryKey: ['lead-score'] });
      queryClient.invalidateQueries({ queryKey: ['analytics'] });
      queryClient.invalidateQueries({ queryKey: ['lead-stats'] });
      queryClient.invalidateQueries({ queryKey: ['analytics'] });
    },
  });

  const onMove = (id: string, status: string) => {
    const lead = leads.find((l) => l._id === id);
    if (!lead || lead.status === status) return;
    move.mutate({ id, status });
  };

  const handleDragEnd = (e: DragEndEvent) => {
    setActiveId(null);
    if (e.over) onMove(String(e.active.id), String(e.over.id));
  };

  if (isLoading) {
    return (
      <div className="flex gap-3 overflow-x-auto pb-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="flex-shrink-0 w-72 card p-3 space-y-3">
            <div className="skeleton h-5 w-1/2" />
            <div className="skeleton h-20 w-full" />
            <div className="skeleton h-20 w-full" />
          </div>
        ))}
      </div>
    );
  }

  const known = new Set(stages.map((s) => s.key));
  const orphans = leads.filter((l) => !known.has(l.status));
  const active = leads.find((l) => l._id === activeId);

  return (
    <DndContext
      sensors={sensors}
      onDragStart={(e: DragStartEvent) => setActiveId(String(e.active.id))}
      onDragEnd={handleDragEnd}
      onDragCancel={() => setActiveId(null)}
    >
      <div className="flex gap-3 overflow-x-auto pb-3 -mx-1 px-1 items-start" data-testid="kanban-board">
        {stages.map((stage) => {
          const cards = leads.filter((l) => l.status === stage.key);
          // The server total, adjusted by cards that moved in or out since the last fetch (optimistic moves).
          const total = Math.max(cards.length, (totals[stage.key] ?? 0) + (cards.length - (ownLoaded[stage.key] ?? 0)));
          const ceiling = limitOf(stage.key) >= columnMax;
          return (
            <Column
              key={stage.key}
              stage={stage}
              stages={stages}
              leads={cards}
              total={total}
              canShowMore={cards.length < total && !ceiling}
              atCeiling={cards.length < total && ceiling}
              onShowMore={() => onShowMore(stage.key)}
              busy={!!isFetching}
              canMoveLead={(l) => canEditLead(user, l)}
              onMove={onMove}
            />
          );
        })}
      </div>
      {orphans.length > 0 && (
        <p className="text-xs mt-2" style={{ color: 'var(--text-muted)' }}>
          {orphans.length} lead{orphans.length > 1 ? 's are' : ' is'} in a stage that no longer exists and {orphans.length > 1 ? 'are' : 'is'} only visible in the table view.
        </p>
      )}
      <DragOverlay>
        {active ? <CardView lead={active} stages={stages} canMove={false} onMove={onMove} dragging /> : null}
      </DragOverlay>
    </DndContext>
  );
};
