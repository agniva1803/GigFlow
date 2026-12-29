import { AlertTriangle, RefreshCw } from 'lucide-react';

/** A failed load, said plainly, with a retry. Used instead of an empty list so "the server is down" never looks like "you have no data". */
export const ErrorState = ({ title, message, onRetry }: { title: string; message?: string; onRetry: () => void }) => (
  <div role="alert" data-testid="error-state" className="card p-8 flex flex-col items-center text-center gap-3">
    <div className="w-12 h-12 rounded-2xl flex items-center justify-center bg-red-50 dark:bg-red-900/20">
      <AlertTriangle className="w-6 h-6 text-red-500" aria-hidden="true" />
    </div>
    <p className="font-semibold" style={{ color: 'var(--text-primary)' }}>{title}</p>
    {message && <p className="text-sm max-w-md" style={{ color: 'var(--text-muted)' }}>{message}</p>}
    <button type="button" onClick={onRetry} className="btn-secondary inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium border" style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}>
      <RefreshCw className="w-4 h-4" aria-hidden="true" /> Try again
    </button>
  </div>
);
