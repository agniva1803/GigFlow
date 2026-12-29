import { AlertCircle } from 'lucide-react';

/** A form-level error (wrong password, server unreachable, ...). Announced to screen readers when it appears. */
export const FormAlert = ({ message, testId = 'form-alert' }: { message: string | null; testId?: string }) =>
  message ? (
    <div
      role="alert"
      data-testid={testId}
      className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-900/20 dark:text-red-300"
    >
      <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" aria-hidden="true" />
      <span>{message}</span>
    </div>
  ) : null;
