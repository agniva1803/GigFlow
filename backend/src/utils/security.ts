/** Escape a string so it is matched literally inside a RegExp. */
export const escapeRegex = (input: string): string => input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Escape user-controlled text before interpolating it into HTML (emails). */
export const escapeHtml = (input: unknown): string =>
  String(input ?? '').replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch]);

/**
 * Strip CR/LF and other control characters so user text placed in an email
 * header (e.g. the subject) cannot inject extra headers.
 */
export const sanitizeHeaderValue = (input: unknown): string =>
  // eslint-disable-next-line no-control-regex
  String(input ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
