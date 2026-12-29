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

type View = 'board' | 'table';
const VIEW_KEY = 'gigflow:leads-view';
const BOARD_LIMIT = 100; // the API's page-size ceiling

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

  // The board shows everything that matches in one page (no per-column paging); the table pages normally.
  const queryFilters = {
    ...filters,
    search: debouncedSearch || undefined,
    ...(view === 'board' ? { page: 1, limit: BOARD_LIMIT } : {}),
  };

  const { data, isLoading } = useQuery({
    queryKey: ['leads', queryFilters],
    queryFn: () => leadsApi.getLeads(queryFilters),
  });

  const leads = data?.data ?? [];
  const pagination = data?.pagination;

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
            {pagination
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
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs bg-brand-50 dark:bg-brand-900/30 text-brand-600 dark:text-brand-400 hover:bg-brand-100 transition-colors"
            >
              Stage: {stages.find((s) => s.key === filters.status)?.label ?? filters.status} ×
            </button>
          )}
          {filters.source && (
            <button
              onClick={() => handleFiltersChange({ source: '', page: 1 })}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs bg-brand-50 dark:bg-brand-900/30 text-brand-600 dark:text-brand-400 hover:bg-brand-100 transition-colors"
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

      {view === 'board' ? (
        <>
          {pagination && pagination.total > BOARD_LIMIT && (
            <p className="text-xs rounded-xl px-3 py-2 bg-amber-50 dark:bg-amber-900/20 text-amber-800 dark:text-amber-300" role="status">
              Showing the latest {BOARD_LIMIT} of {pagination.total} matching leads. Narrow the filters, or use the table view to page through all of them.
            </p>
          )}
          <KanbanBoard leads={leads} stages={stages} isLoading={isLoading} />
        </>
      ) : (
        <LeadTable
          leads={leads}
          isLoading={isLoading}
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
