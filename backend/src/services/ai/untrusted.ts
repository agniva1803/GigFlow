/**
 * Prompt-injection hygiene for data that flows from the database to the model.
 *
 * Lead names, notes, task titles and activity text are typed by users or
 * imported from CSV — i.e. attacker-controllable. They are never placed in the
 * system prompt and are always returned inside an <untrusted_data> envelope.
 * JSON-encoding plus escaping `<`, `>` and `&` makes it impossible for the data
 * to contain a literal closing tag and "break out" of the envelope.
 *
 * This reduces risk; it does not eliminate it. The structural defences are
 * elsewhere: no tool can send, delete or change a lead, and the one write tool
 * only creates an approval request shown to the human.
 */
const MAX_STRING = 600;
export const MAX_TOOL_RESULT_CHARS = 8000;

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u2028\u2029]/g;

const clean = (value: unknown, depth = 0): unknown => {
  if (typeof value === 'string') {
    const v = value.replace(CONTROL, ' ');
    return v.length > MAX_STRING ? `${v.slice(0, MAX_STRING)}…[truncated]` : v;
  }
  if (Array.isArray(value)) return value.slice(0, 50).map((x) => clean(x, depth + 1));
  if (value && typeof value === 'object' && depth < 6) {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, clean(v, depth + 1)]));
  }
  return value;
};

const escapeJson = (json: string): string =>
  json.replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');

export const wrapUntrusted = (data: unknown): string => {
  let json = escapeJson(JSON.stringify(clean(data)));
  if (json.length > MAX_TOOL_RESULT_CHARS) {
    json = JSON.stringify({ truncated: true, note: 'Result too large; ask a narrower question.' });
  }
  return `<untrusted_data>${json}</untrusted_data>`;
};
