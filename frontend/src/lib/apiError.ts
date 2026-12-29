/**
 * A readable message for a failed API call.
 *  - the server answered with a message: show it (wrong password, weak password, ...);
 *  - the server answered without one: show the fallback;
 *  - no answer at all (offline, server asleep, wrong API address, or the browser blocked the call
 *    because the server does not allow this site's address): say the server could not be reached,
 *    instead of a vague "failed" that sends people looking at the wrong thing.
 */
export const apiErrorMessage = (err: unknown, fallback: string): string => {
  const e = err as { response?: { data?: { message?: string } } } | null | undefined;
  const msg = e?.response?.data?.message;
  if (msg) return msg;
  if (!e?.response) {
    return "Can't reach the server. Check your connection and try again. On free hosting the server can take up to a minute to wake up.";
  }
  return fallback;
};
