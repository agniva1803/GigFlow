# GigFlow: client-readiness assessment (30 Dec 2026)

An honest summary of what GigFlow is today, what was checked, and what a client should and should not be told.
Everything marked "verified" was run in the build sandbox against a local database. **Nothing on the live
Render/Vercel/Atlas deployment was verified from here** (the sandbox cannot reach those sites).

## What it is

A full-stack sales-leads dashboard: sign-up and sign-in with roles (admin / sales), leads with a configurable
pipeline (board with drag-and-drop, and a table), assignment to team members, follow-up tasks, an audit trail,
CSV import and export, a dashboard with clearly labelled numbers, an explainable lead score, and a Copilot
that answers questions about the pipeline and asks before changing anything.

## Brief checklist: what existed and what was added

| Brief item | State |
|---|---|
| Auth, roles, ownership rules | Already present (JWT, admin/sales, one policy module). Added: visible password rules, clear errors, no public demo credentials |
| Assign leads to users | Added (`GET /api/users`, assignee picker and column). Sales users can assign only to themselves; admins to anyone |
| Demo data | Added: `npm run seed:demo` (multi-user, command line) and a **Load sample data button** (one user, no command line, off unless `ENABLE_SAMPLE_DATA=true`). Both synthetic; the seed refuses production and remote databases without confirmation |
| Board and dashboard clarity | Added: true column totals, Show more, error states with retry, "Right now / All time" tags and definitions |
| Follow-up tasks | Fixed bucket overlap; Upcoming added; honest wording about reminders (in-app only) |
| Score explanations | Already present and matching the backend: factors, points, reasons, cap, disclaimer ("fixed rules, not learned") |
| Copilot UX | Already present: shows the active engine, pending approvals, daily usage, and a clear "switched off" state |
| Security | Headers and CSP added, mail link fixed, dependency audit clean, token storage analysed. See SECURITY.md |
| Accessibility and responsive | Scanned and fixed, tests added. See ACCESSIBILITY.md |
| Email / push notifications | **Not built, and the UI does not claim them** |
| Forgot-password | **Not built** (needs an email service) |

## Verified (executed)

- Backend: 21 suites, **548 tests** passed on the sample-data branch; TypeScript clean.
- Browser tests (Playwright, Chromium): **67** passed in cookie mode (the token-mode run was done before the sample-data work), against the real frontend build and API with a local
  database; includes assignment, auth, board with 121 leads, follow-ups, security headers and accessibility.
- Frontend lint, typecheck and production build clean.
- `npm audit --omit=dev`: 0 vulnerabilities in backend, frontend, e2e.
- Many of the tests were checked by deliberately breaking the code and confirming a test fails ("mutation
  checks"); a few weak tests were found and strengthened that way.
- `scripts/smoke.sh` passes against a local API and frontend and fails when the security headers are removed.

## Not verified: say so to a client

- The live deployment after the latest merges (confirm Render redeploy and Vercel rebuild, then run the smoke script).
- GitHub Actions results on `main`, including the browser-test job.
- The real Anthropic API. The Copilot's "real model" mode has only been tested against a scripted stand-in;
  the built-in assistant is rule-based and sends no data to third parties.
- Browsers other than Chromium, real phones, screen readers.
- Docker builds. The demo seed against any hosted database.
- Performance with thousands of leads beyond the 121-lead board test.

## Known limits to disclose

- The live site keeps the login token in browser storage (token mode). An HttpOnly-cookie mode is built and tested
  but **not switched on** (needs a Vercel rewrite; see SECURITY.md). Logout does not revoke a token copied by other
  means (up to 7 days). Recommend cookie mode for clients with sensitive data.
- Public registration is open (new users are `sales`). Invite-only is a small change on request.
- Render free tier sleeps (first request ~50 s); free Atlas pauses after long inactivity.
- Rate-limit counters are in memory (reset on restart; per instance).
- Board: no manual ordering inside a column. Dashboard: no date-range filter, no cohort conversion.
- Backend `npm run lint` is broken (pre-existing; not part of CI).

## Deployment steps (no automatic deploys were made)

1. Merge to `main`. Render: **Manual Deploy** (deploys are manual). Vercel: it rebuilds from `main`.
2. Check Render env: `MONGODB_URI`, `JWT_SECRET` (32+ chars), `CLIENT_URL` (exact Vercel origin), `TRUST_PROXY=1`,
   optional `JWT_EXPIRES_IN=12h`. Vercel: `VITE_API_URL=https://<render-host>/api`.
3. Run `scripts/smoke.sh https://<render-host> https://<vercel-host>`; then sign up, create a lead, move it on
   the board, add a follow-up, open Copilot, by hand.
4. For a public demo: a **separate** Atlas database and Render service, then `npm run seed:demo` from your computer
   with `CONFIRM_SEED_DATABASE=<db name>` (see DEPLOYMENT.md). Never seed the database real data lives in.

## Assessment

**Ready to show as a portfolio piece and as a starting point for small-business clients** who need a lead
tracker with clear numbers, assignment and follow-ups, provided the live site is rechecked after the latest
deploy and the limits above are stated honestly. **Not yet ready, without extra work, for:** handling regulated
or highly sensitive data (needs cookie sessions, server-side logout, backups plan), clients who need email
reminders or password reset, or anything promising AI predictions (the score is a heuristic, not a forecast).

## Suggested portfolio / Upwork presentation

1. **One-line pitch**: "A sales-lead dashboard with an explainable lead score and an assistant that asks before it acts."
2. **Live demo link**: a separate demo service with `ENABLE_SAMPLE_DATA=true`, so a visitor signs up and clicks "Load sample data". (For an admin/team view use `seed:demo` and share its random password privately.)
3. **60-second video** (login, board drag, lead score breakdown, follow-ups, Copilot approval).
4. **Three screenshots**: dashboard with "Right now / All time" tags; board with column totals; score breakdown.
5. **What I built vs what I inherited**: a short honest table (the checklist above).
6. **Engineering proof**: 548 backend + 67 browser tests, security headers, accessibility scan, mutation checks.
7. **Limits**: the list above. Clients trust a freelancer who states them first.
8. **Services you can offer**: customise stages and fields, add email reminders, invite-only sign-up, cookie sessions,
   CSV migration, deployment on the client's own accounts.
