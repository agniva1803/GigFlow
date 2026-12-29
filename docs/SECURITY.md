# GigFlow security review (30 Dec 2026)

Read-only review of the code first, then only the low-risk fixes listed under "Changed". Nothing here
changes an API contract. Claims below are limited to what was checked; the last section says what was not.

## Changed in this review

| Finding | Fix | Test |
|---|---|---|
| The Vercel site sent no browser security headers (`vercel.json` had only the SPA rewrite). | `frontend/vercel.json` now sends a Content-Security-Policy (`script-src 'self'`, no inline or eval scripts, `object-src 'none'`, `frame-ancestors 'none'`, `connect-src` limited to the site and `*.onrender.com`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy` and `Permissions-Policy`. | `e2e/tests/security.spec.ts` |
| Lead detail built `mailto:${lead.email}` unencoded. The server accepts addresses such as `x?bcc=a&body=hi@host`, which would add recipients or text to the mail window. | The address is now `encodeURIComponent`-encoded (the Copilot draft link already was). | same spec |

How the headers are tested: `vite preview` (used by the browser tests) now serves the same headers, read
straight from `vercel.json`, with only the API origin swapped. The tests check the headers, check the policy
is actually enforced (an injected inline script does not run, a call to another site is blocked), and open
every main screen looking for any violation of the app's own policy. Sabotaging the policy or the encoding
makes them fail (6 mutations, all caught).

If you add a third-party script, font host or API, add it to the policy in `vercel.json`, otherwise the
browser will block it and the e2e test will say so.

## Token storage: localStorage vs HttpOnly cookie (decision, not yet migrated)

**Today.** After login the JWT (default lifetime 7 days, `JWT_EXPIRES_IN`) sits in `localStorage` and is sent
as `Authorization: Bearer`. The server re-reads the user from the database on every request.

**Risk.** Any script that runs on the page can read the token. Today there is no sink for that: no
`dangerouslySetInnerHTML`, `innerHTML`, `eval` or `target="_blank"` in `frontend/src`, React escapes output,
and the new CSP blocks inline and third-party scripts, which is the most common way such a script arrives.
So the likelihood is low, but the impact (account takeover for up to 7 days) is not.

**HttpOnly cookie option.** JavaScript could not read the token at all. Costs:
- The frontend (`vercel.app`) and API (`onrender.com`) are different sites. A cross-site cookie needs
  `SameSite=None; Secure` and is increasingly blocked by browsers (Safari, Chrome privacy settings), which
  would randomly break login for some clients. The reliable way is to serve the API from the same origin,
  e.g. a Vercel rewrite of `/api/*` to Render, or a custom domain with a shared parent. That changes how
  `VITE_API_URL` is used and removes the Render-direct CORS path.
- Cookies are sent automatically, so CSRF protection becomes necessary (SameSite=Lax/Strict plus a
  CSRF token or an `Origin` check on state-changing routes).
- Logout can then really clear the session, and a server-side revocation list becomes possible.
- Changes to login/register responses, the axios layer, CORS (`credentials`), the e2e helpers and the
  Postman collection. This is a contract change and needs its own milestone.

**Recommendation.** Keep the bearer token for the portfolio demo and for clients who only need a working
dashboard, with the CSP now in place. Migrate to the same-origin cookie design when a client needs it (for
example handling real customer data). Not decided by the owner yet; nothing was migrated.

## Other findings

| Area | Finding | Status |
|---|---|---|
| JWT | HS256 pinned on sign and verify; secret validated at boot (weak or placeholder values refuse to start). | OK |
| Authorization | Role and existence are re-read from the database on every request; a deleted or demoted user is cut off immediately. Ownership and assignment go through one policy module. | OK |
| Logout | Client-side only. A copied token stays valid until it expires (up to 7 days). | Open. Lower `JWT_EXPIRES_IN` (e.g. `12h`) in Render for shorter exposure, or add revocation with the cookie milestone. |
| Admin accounts | Public registration always creates `sales`. There is no admin-management endpoint, so admins are created in the database or by the demo seed. No privilege-escalation path was found. | OK |
| Open registration | Anyone can create a sales account on a public deployment. A sales user only sees their own leads, but a client may not want strangers signing up. | Open. An env switch (invite-only) is a small change if a client asks. |
| Rate limiting | Auth 20/15 min, bulk import 10/hour, Copilot per user, rest 300/15 min; proxy-aware. Counters are in memory, so they reset on restart and are per instance. | OK for one instance |
| Error leakage | Unexpected failures return a generic 500. | OK |
| Swagger UI | `/api-docs` is public. It documents routes only, no data. | Accepted; mention to clients. |
| Dependencies | `npm audit --omit=dev`: 0 vulnerabilities in backend, frontend and e2e (30 Dec 2026). Re-run before each client delivery. | OK |
| Fonts | The app loads Google Fonts. That sends visitors' IPs to Google and is allowed explicitly in the CSP. Self-hosting the fonts would remove it. | Accepted |

## Not verified

- The headers on the live Vercel site (the sandbox cannot reach it): after the next Vercel deploy, check them
  in the browser dev tools (Network, the page request, Response Headers) and confirm login still works.
- CSP in browsers other than Chromium.
- No external penetration test or automated scanner was run.
