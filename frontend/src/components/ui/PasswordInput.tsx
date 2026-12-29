import { forwardRef, useState } from 'react';
import type { InputHTMLAttributes } from 'react';
import { Lock, Eye, EyeOff } from 'lucide-react';

interface PasswordInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: string;
  error?: string;
  /** id of an element (e.g. the requirements list) that describes this field. */
  hintId?: string;
}

/** A password field with a labelled show/hide button. Shared by sign-in and sign-up. */
export const PasswordInput = forwardRef<HTMLInputElement, PasswordInputProps>(
  ({ label, error, hintId, id = 'password', className = '', ...props }, ref) => {
    const [visible, setVisible] = useState(false);
    const errorId = `${id}-error`;
    const describedBy = [error ? errorId : null, hintId ?? null].filter(Boolean).join(' ') || undefined;
    return (
      <div>
        <label className="label" htmlFor={id}>{label}</label>
        <div className="relative">
          <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
          <input
            ref={ref}
            id={id}
            type={visible ? 'text' : 'password'}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            className={`input pl-9 pr-10 ${error ? 'border-red-400' : ''} ${className}`}
            {...props}
          />
          <button
            type="button"
            onClick={() => setVisible((v) => !v)}
            aria-label={visible ? 'Hide password' : 'Show password'}
            aria-pressed={visible}
            className="absolute right-1.5 top-1/2 -translate-y-1/2 p-2 rounded-lg"
            style={{ color: 'var(--text-muted)' }}
          >
            {visible ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
          </button>
        </div>
        {error && <p id={errorId} className="mt-1.5 text-xs text-red-600 dark:text-red-400">{error}</p>}
      </div>
    );
  }
);
PasswordInput.displayName = 'PasswordInput';
