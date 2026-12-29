import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus, Upload, LayoutGrid, Table2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { leadsApi } from '../api/leads';
import type { LeadFilters } from '../types';
import { LeadTable } from '../components/leads/LeadTable';
import { LeadFiltersBar } from '../components/leads/LeadFiltersBar';
import { Modal } from '../components/ui/Modal';
import { LeadForm } from '../components/leads/LeadForm';
import { BulkImportModal } from '../components/leads/BulkImportModal';
import { Button } from '../components/ui/Button';
import { useDebounce } from '../hooks/useDebounce';
import { useStages } from '../hooks/useStages';
import { KanbanBoard } from '../components/pipeline/KanbanBoard';
import { useBoardLeads, COLUMN_MAX } from '../hooks/useBoardLeads';
import { ErrorState } from '../components/ui/ErrorState';

type View = 'board' | 'table';
const VIEW_KEY = 'gigflow:leads-view';

const readView = (): View => {
  try {
    return localStorage.getItem(VIEW_KEY) === 'table' ? 'table' : 'board';
  } catch {
    return 'board';
  }
};

const DEFAULT_FILTERS: LeadFilters = {
  page: 1,
  limit: 10,
  sort: 'latest',
  status: '',
  source: '',
  search: '',
};

export const LeadsPage = () => {
  const [filters, setFilters] = useState<LeadFilters>(DEFAULT_FILTERS);
  const [searchInput, setSearchInput] = useState('');
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [view, setViewState] = useState<View>(readView);
  const { stages } = useStages();

  const setView = (v: View) => {
    setViewState(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* storage unavailable: the choice just won't persist */
    }
  };

  const debouncedSearch = useDebounce(searchInput, 400);

  const queryFilters = { ...filters, search: debouncedSearch || undefined };

  // Table view: one page at a time. Board view: each stage loads its own cards and its own true total.
  const tableQuery = useQuery({
    queryKey: ['leads', 'table', queryFilters],
    queryFn: () => leadsApi.getLeads(queryFilters),
    enabled: view === 'table',
  });
  const board = useBoardLeads(stages, { status: filters.status, source: filters.source, search: debouncedSearch || undefined, sort: filters.sort }, view === 'board');

  const leads = tableQuery.data?.data ?? [];
  const pagination = tableQuery.data?.pagination;
  const boardTotal = Object.values(board.totals).reduce((a, b) => a + b, 0);
  const loadFailed = view === 'board' ? board.isError : tableQuery.isError;
  const retry = () => (view === 'board' ? board.refetch() : tableQuery.refetch());

  const handleFiltersChange = (partial: Partial<LeadFilters>) => {
    setFilters((prev) => ({ ...prev, ...partial }));
  };

  const handleExport = async () => {
    setIsExporting(true);
    try {
      await leadsApi.exportCSV(queryFilters);
      toast.success('CSV exported successfully!');
    } catch {
      toast.error('Failed to export CSV');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-display font-bold" style={{ color: 'var(--text-primary)' }}>
            Leads
          </h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--text-muted)' }}>
            {loadFailed
              ? 'Manage your leads pipeline'
              : view === 'board' && !board.isLoading
              ? `${boardTotal} lead${boardTotal !== 1 ? 's' : ''} ${filters.status || filters.source || debouncedSearch ? 'match' : 'total'}`
              : pagination
              ? `${pagination.total} lead${pagination.total !== 1 ? 's' : ''} total`
              : 'Manage your leads pipeline'}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex rounded-xl p-0.5" role="group" aria-label="View" style={{ backgroundColor: 'var(--bg-tertiary)' }}>
            {([['board', LayoutGrid, 'Board'], ['table', Table2, 'Table']] as const).map(([v, Icon, label]) => (
              <button
                key={v}
                onClick={() => setView(v)}
                aria-pressed={view === v}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] text-xs font-medium transition-colors ${view === v ? 'bg-white dark:bg-slate-700 shadow-sm' : ''}`}
                style={{ color: view === v ? 'var(--text-primary)' : 'var(--text-muted)' }}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            ))}
          </div>
          <Button variant="secondary" onClick={() => setIsImportOpen(true)}>
            <Upload className="w-4 h-4" />
            Import CSV
          </Button>
          <Button onClick={() => setIsCreateOpen(true)}>
            <Plus className="w-4 h-4" />
            Add Lead
          </Button>
        </div>
      </div>

      {/* Filters */}
      <LeadFiltersBar
        filters={filters}
        onChange={handleFiltersChange}
        onExport={handleExport}
        isExporting={isExporting}
        searchValue={searchInput}
        onSearchChange={(val) => {
          setSearchInput(val);
          setFilters((f) => ({ ...f, page: 1 }));
        }}
      />

      {/* Active filters pills */}
      {(filters.status || filters.source) && (
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Active filters:</span>
          {filters.status && (
            <button
              onClick={() => handleFiltersChange({ status: '', page: 1 })}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs bg-brand-50 dark:bg-brand-900/30 text-brand-700 dark:text-brand-400 hover:bg-brand-100 transition-colors"
            >
              Stage: {stages.find((s) => s.key === filters.status)?.label ?? filters.status} ×
            </button>
          )}
          {filters.source && (
            <button
              onClick={() => handleFiltersChange({ source: '', page: 1 })}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs bg-brand-50 dark:bg-brand-900/30 text-brand-700 dark:text-brand-400 hover:bg-brand-100 transition-colors"
            >
              Source: {filters.source} ×
            </button>
          )}
          <button
            onClick={() => {
              setFilters(DEFAULT_FILTERS);
              setSearchInput('');
            }}
            className="text-xs hover:underline"
            style={{ color: 'var(--text-muted)' }}
          >
            Clear all
          </button>
        </div>
      )}

      {loadFailed ? (
        <ErrorState
          title="Couldn't load your leads"
          message="Nothing was changed. Check your connection and try again. On free hosting the server can take up to a minute to wake up."
          onRetry={() => void retry()}
        />
      ) : view === 'board' ? (
        <KanbanBoard
          leads={board.leads}
          stages={stages}
          isLoading={board.isLoading}
          totals={board.totals}
          ownLoaded={board.ownLoaded}
          columnMax={COLUMN_MAX}
          limitOf={board.limitOf}
          onShowMore={board.showMore}
          isFetching={board.isFetching}
        />
      ) : (
        <LeadTable
          leads={leads}
          isLoading={tableQuery.isLoading}
          pagination={pagination}
          onPageChange={(page) => handleFiltersChange({ page })}
        />
      )}

      {/* Create Lead Modal */}
      <Modal isOpen={isCreateOpen} onClose={() => setIsCreateOpen(false)} title="Add New Lead">
        <LeadForm onSuccess={() => setIsCreateOpen(false)} />
      </Modal>

      {/* Bulk Import Modal */}
      <Modal isOpen={isImportOpen} onClose={() => setIsImportOpen(false)} title="Import Leads from CSV" size="lg">
        <BulkImportModal onSuccess={() => setIsImportOpen(false)} />
      </Modal>
    </div>
  );
};
