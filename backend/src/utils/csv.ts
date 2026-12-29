import { stringify } from 'csv-stringify/sync';

/** Hard ceiling on exported rows so one request cannot dump/scan the whole collection. */
export const MAX_EXPORT_ROWS = 5000;

/**
 * Neutralise spreadsheet formula injection (CWE-1236). A cell beginning with
 * = + - @ (or a tab / carriage return) is executed as a formula by Excel and
 * Google Sheets when the CSV is opened. Prefixing a single quote makes the
 * spreadsheet treat it as text.
 */
export const neutralizeCsvCell = (value: unknown): string => {
  const s = value == null ? '' : String(value);
  return /^[\t\r]|^\s*[=+\-@]/.test(s) ? `'${s}` : s;
};

export const capRows = <T>(rows: T[]): { rows: T[]; truncated: boolean } => ({
  rows: rows.slice(0, MAX_EXPORT_ROWS),
  truncated: rows.length > MAX_EXPORT_ROWS,
});

interface ExportableLead {
  name: string;
  email: string;
  status: string;
  source: string;
  notes?: string;
  createdAt: Date | string;
}

export const leadsToCsv = (leads: ExportableLead[]): string =>
  stringify(
    leads.map((lead) => ({
      Name: neutralizeCsvCell(lead.name),
      Email: neutralizeCsvCell(lead.email),
      Status: neutralizeCsvCell(lead.status),
      Source: neutralizeCsvCell(lead.source),
      Notes: neutralizeCsvCell(lead.notes),
      // ISO-8601 is locale-independent (toLocaleDateString varies per server).
      'Created At': new Date(lead.createdAt).toISOString(),
    })),
    { header: true }
  );
