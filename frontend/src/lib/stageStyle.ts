import type { Stage, StageColor } from '../types';

/**
 * Tailwind only generates classes it can see as complete strings, so every
 * colour is spelled out here rather than built as `bg-${color}-100`.
 */
export const STAGE_STYLES: Record<StageColor, { badge: string; dot: string; bar: string; ring: string }> = {
  slate: { badge: 'bg-slate-100 text-slate-700 dark:bg-slate-700/50 dark:text-slate-200', dot: 'bg-slate-500', bar: 'bg-slate-500', ring: 'border-slate-400' },
  blue: { badge: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300', dot: 'bg-blue-500', bar: 'bg-blue-500', ring: 'border-blue-400' },
  amber: { badge: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300', dot: 'bg-amber-500', bar: 'bg-amber-500', ring: 'border-amber-400' },
  green: { badge: 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300', dot: 'bg-green-500', bar: 'bg-green-500', ring: 'border-green-400' },
  purple: { badge: 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300', dot: 'bg-purple-500', bar: 'bg-purple-500', ring: 'border-purple-400' },
  red: { badge: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300', dot: 'bg-red-500', bar: 'bg-red-500', ring: 'border-red-400' },
  teal: { badge: 'bg-teal-100 text-teal-700 dark:bg-teal-900/40 dark:text-teal-300', dot: 'bg-teal-500', bar: 'bg-teal-500', ring: 'border-teal-400' },
  pink: { badge: 'bg-pink-100 text-pink-700 dark:bg-pink-900/40 dark:text-pink-300', dot: 'bg-pink-500', bar: 'bg-pink-500', ring: 'border-pink-400' },
};

export const STAGE_COLOR_OPTIONS = Object.keys(STAGE_STYLES) as StageColor[];

/** A stage that no longer exists (deleted, or an old lead) still renders, in neutral grey. */
export const fallbackStage = (key: string): Stage => ({
  _id: key,
  key,
  label: key,
  order: Number.MAX_SAFE_INTEGER,
  color: 'slate',
  kind: 'open',
});

export const DAY_MS = 24 * 3600 * 1000;

export const daysSince = (iso: string | undefined, now = Date.now()): number =>
  iso ? Math.max(0, Math.floor((now - new Date(iso).getTime()) / DAY_MS)) : 0;

/** The viewer's local day as ISO bounds. The server cannot know the person's time zone. */
export const localDayBounds = (now = new Date()) => {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const end = new Date(start.getTime() + DAY_MS);
  return { dayStart: start.toISOString(), dayEnd: end.toISOString() };
};
