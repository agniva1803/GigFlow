import { useState } from 'react';
import { Copy, Mail, Check } from 'lucide-react';
import toast from 'react-hot-toast';
import type { AiEmailDraft } from '../../types';
import { Button } from '../ui/Button';

/** A model-written draft. It is only ever shown: the app has no way to send it. */
export const EmailDraftCard = ({ draft }: { draft: AiEmailDraft }) => {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`Subject: ${draft.subject}\n\n${draft.body}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Could not copy. Select the text and copy it manually.');
    }
  };
  const mailto = `mailto:${encodeURIComponent(draft.to)}?subject=${encodeURIComponent(draft.subject)}&body=${encodeURIComponent(draft.body)}`;

  return (
    <div className="rounded-xl border p-3.5" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg-secondary)' }} data-testid="email-draft">
      <div className="flex items-center justify-between gap-2 mb-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
          <Mail className="w-3.5 h-3.5" /> Email draft
        </span>
        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300">NOT SENT</span>
      </div>
      <p className="text-xs mb-1" style={{ color: 'var(--text-muted)' }}>To: {draft.to}</p>
      <p className="text-sm font-semibold mb-1.5" style={{ color: 'var(--text-primary)' }}>{draft.subject}</p>
      <p className="text-sm whitespace-pre-wrap break-words" style={{ color: 'var(--text-secondary)' }}>{draft.body}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={copy}>
          {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} {copied ? 'Copied' : 'Copy'}
        </Button>
        <a
          href={mailto}
          className="inline-flex items-center justify-center gap-2 font-medium rounded-xl px-3 py-1.5 text-xs bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors"
        >
          <Mail className="w-3.5 h-3.5" /> Open in mail app
        </a>
      </div>
      <p className="mt-2 text-xs" style={{ color: 'var(--text-muted)' }}>Review and edit before sending. GigFlow never sends email for you.</p>
    </div>
  );
};
