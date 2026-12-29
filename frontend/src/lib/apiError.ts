interface ApiErrorShape {
  response?: { status?: number; data?: { message?: string; errors?: { path?: string; param?: string; msg?: string }[] } };
}

/**
 * A readable message for a failed API call.
 *  - validation failed: the first specific reason ("Password must be at least 8 characters"), not "Validation failed";
 *  - the server answered with a message: show it (wrong password, duplicate email, too many attempts, ...);
 *  - the server answered without one: show the fallback;
 *  - no answer at all (offline, server asleep, wrong API address, or the browser blocked the call
 *    because the server does not allow this site's address): say the server could not be reached,
 *    instead of a vague "failed" that sends people looking at the wrong thing.
 */
export const apiErrorMessage = (err: unknown, fallback: string): string => {
  const e = err as ApiErrorShape | null | undefined;
  const first = e?.response?.data?.errors?.find((x) => x?.msg)?.msg;
  if (first) return first;
  const msg = e?.response?.data?.message;
  if (msg) return msg;
  if (!e?.response) {
    return "Can't reach the server. Check your connection and try again. On free hosting the server can take up to a minute to wake up.";
  }
  return fallback;
};

/** Field -> message for a 400 validation response, so the text can sit next to the field it is about. */
export const apiFieldErrors = (err: unknown): Record<string, string> => {
  const list = (err as ApiErrorShape | null | undefined)?.response?.data?.errors;
  const out: Record<string, string> = {};
  for (const x of Array.isArray(list) ? list : []) {
    const field = x?.path ?? x?.param;
    if (field && x?.msg && !out[field]) out[field] = x.msg;
  }
  return out;
};

export const apiStatus = (err: unknown): number | undefined => (err as ApiErrorShape | null | undefined)?.response?.status;
