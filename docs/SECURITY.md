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

## Token storage: HttpOnly cookie mode (built, opt-in, not yet switched on in production)

**Two modes, same backend.**
- `token` (default, what the live site uses today): the JWT is kept in `localStorage` and sent as a Bearer header.
  Any script that runs on the page could read it. Low likelihood (no XSS sink, CSP in place), high impact.
- `cookie` (`VITE_AUTH_MODE=cookie`): login and register also set an **HttpOnly** cookie (`gigflow_session`,
  `SameSite=Lax`, `Secure` in production, path `/api`, lifetime = `JWT_EXPIRES_IN`). The frontend then keeps no token
  at all (only the display profile), and no script can read the cookie. Sign-out calls `POST /api/auth/logout`, which
  clears it. The response body still includes the token so API clients and the Postman collection keep working.

**What the server does with cookies.** The `Authorization` header wins if present; otherwise the cookie is used. A
cookie-authenticated request that changes data (POST/PUT/PATCH/DELETE) is refused with 403 unless its `Origin`
header is on the CORS allow-list (CSRF defence on top of `SameSite=Lax`). Reads need no Origin. Bearer requests are
unaffected. The user is still re-read from the database on every request, so deleting or demoting someone cuts the
cookie off immediately. CORS now sends `Access-Control-Allow-Credentials` only for exact allow-listed origins.

**Why it is opt-in.** A `SameSite=Lax` cookie is only sent when the app and the API share a *site*. Today they do not
(`vercel.app` vs `onrender.com`), and cross-site cookies are blocked by Safari and by Chrome privacy settings. So
cookie mode needs the API to appear under the app's own address, through a Vercel rewrite. Doing that is a deployment
change, not a code change, so nothing flips until you do it:

1. In `frontend/vercel.json`, add this **first** in `rewrites` (before the catch-all), with your own Render host:
   `{ "source": "/api/:path*", "destination": "https://<your-render-host>/api/:path*" }`
2. Vercel env: `VITE_API_URL=/api` and `VITE_AUTH_MODE=cookie`, then redeploy (these are baked in at build time).
3. Render env: keep `CLIENT_URL` as the exact Vercel origin (it is also the allowed `Origin`) and set
   **`TRUST_PROXY=2`** (Vercel, then Render, sit in front of the app; with 1 every visitor would share one
   rate-limit bucket).
4. Everyone has to sign in once more (old browser tokens are discarded).
5. Run `scripts/smoke.sh`, then sign in, reload, sign out and reload by hand.

**Risks of the rewrite, unverified.** I could not test it against Vercel and Render. Render's free instance needs
~50 s to wake up, and Vercel may give up on a proxied request sooner, so the first request after a sleep could fail
with a gateway error. If that happens, switch the two Vercel variables back and redeploy; token mode still works
because the backend accepts both. A custom domain for both services (e.g. `app.example.com` and `api.example.com`)
would avoid the proxy and the timeout concern, at the cost of owning a domain.

**Still true in cookie mode.** The token is stateless, so signing out clears the cookie but does not invalidate a
token that was copied some other way before it expires. Cookies make copying much harder, not impossible. A
server-side revocation list is a further step if a client needs it.

**Tested:** 19 backend tests (cookie flags, CSRF refusal for every changing method, tampered or garbage cookies,
bearer priority, logout, CORS credentials) and 7 browser tests (token not in storage or `document.cookie`, reload,
sign-out, forged cookie, forged-origin request refused, leftover token removed), plus the whole browser suite run in
both modes. 18 deliberate breakages were each caught.

## Other findings

| Area | Finding | Status |
|---|---|---|
| JWT | HS256 pinned on sign and verify; secret validated at boot (weak or placeholder values refuse to start). | OK |
| Authorization | Role and existence are re-read from the database on every request; a deleted or demoted user is cut off immediately. Ownership and assignment go through one policy module. | OK |
| Logout | Clears the browser (and, in cookie mode, the cookie). A token copied by other means stays valid until it expires (7 days by default). | Open. Lower `JWT_EXPIRES_IN` (e.g. `12h`) in Render, or add revocation. |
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
