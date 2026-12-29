const DAY = 24 * 3600 * 1000;

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

export const formatDue = (iso: string, now = new Date()): { text: string; overdue: boolean; today: boolean } => {
  const due = new Date(iso);
  const dayDiff = Math.round((startOfDay(due) - startOfDay(now)) / DAY);
  const time = due.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  const overdue = due.getTime() < now.getTime();
  if (dayDiff === 0) return { text: `Today, ${time}`, overdue, today: true };
  if (dayDiff === 1) return { text: `Tomorrow, ${time}`, overdue, today: false };
  if (dayDiff === -1) return { text: `Yesterday, ${time}`, overdue, today: false };
  const date = due.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(due.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
  return { text: dayDiff < 0 ? `${-dayDiff} days overdue · ${date}` : `${date}, ${time}`, overdue, today: false };
};

/** Value for <input type="datetime-local"> in the viewer's local time. */
export const toLocalInput = (d: Date): string => {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** Quick due-date choices, all at 10:00 local time. */
export const quickDueOptions = (now = new Date()): { label: string; date: Date }[] => {
  const at10 = (offsetDays: number) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offsetDays, 10, 0, 0);
    return d;
  };
  const today = at10(0);
  return [
    ...(today.getTime() > now.getTime() ? [{ label: 'Today', date: today }] : []),
    { label: 'Tomorrow', date: at10(1) },
    { label: 'In 3 days', date: at10(3) },
    { label: 'Next week', date: at10(7) },
  ];
};
