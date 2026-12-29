import type { ScoreBand } from '../../types';

const STYLE: Record<ScoreBand, string> = {
  high: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300',
  medium: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300',
  low: 'bg-slate-200 text-slate-700 dark:bg-slate-700/60 dark:text-slate-200',
};
const WORD: Record<ScoreBand, string> = { high: 'High', medium: 'Medium', low: 'Low' };

/** The band is spelled out, so colour is never the only signal. */
export const ScoreBadge = ({ score, band }: { score: number; band: ScoreBand }) => (
  <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${STYLE[band]}`} title={`Score ${score} of 100`}>
    <span className="font-mono">{score}</span>
    <span className="font-medium">{WORD[band]}</span>
  </span>
);
