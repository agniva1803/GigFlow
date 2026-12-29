/**
 * How the browser proves who you are.
 *
 *  - "cookie": the server sets an HttpOnly cookie; no script can read it, and the token is never kept in
 *    localStorage. Needs the app and the API on the SAME site, e.g. VITE_API_URL=/api with a Vercel rewrite to the
 *    backend (docs/SECURITY.md has the exact steps).
 *  - "token" (default): the previous behaviour. The token sits in localStorage and is sent as a Bearer header.
 *    Works with the API on any other host, so nothing breaks until the operator opts in.
 */
export const COOKIE_MODE = import.meta.env.VITE_AUTH_MODE === 'cookie';
