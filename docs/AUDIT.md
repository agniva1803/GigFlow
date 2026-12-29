# GigFlow — repository audit and Milestone 1 outcome

Audit date: 29 Dec 2026. Baseline: `main` at `da5d146`. Result: branch `feature/reactivation-m1-security`.

This document separates **what was verified by running it** from **what was not**. Section 7 lists exactly what could not be run.

## 1. Existing functionality (baseline)

JWT auth with `admin`/`sales` roles; lead CRUD with status/source filters, search, sort and pagination; dashboard stats; per-lead activity timeline; bulk CSV import; CSV export; email notifications (SMTP or console); Swagger UI; Jest/Supertest suite; GitHub Actions CI; Docker files; Vercel + Render + Atlas deployment. All of it was kept; nothing was removed except the HTTP seed route (see S4).

## 2. Architecture

```mermaid
flowchart LR
  B[Browser<br/>React · Zustand · TanStack Query] -->|HTTPS, Bearer JWT| V[Vercel static hosting]
  B -->|/api| R[Render: Express API]
  subgraph API[Express API]
    direction TB
    M1[helmet · CORS allow-list · 1 MB body limit · rate limits]
    M2[authenticate: verify HS256 + reload user]
    M3[zod / express-validator input validation]
    P[policies/leadAccess — the one permission module]
    C[controllers → services]
  end
  R --> API
  API -->|Mongoose 9| A[(MongoDB Atlas<br/>users · leads · activities)]
  API -.->|nodemailer| S[SMTP / console in dev]
```

Request path for a lead mutation: `rate limit → authenticate (DB re-check of role) → validate → controller → leadAccess policy → Mongoose → Activity log → notification (non-fatal)`.

## 3. Findings and status after Milestone 1

Severity is my judgement. "Test" names the regression test that fails if the fix is removed (verified by mutation, section 6).

| ID | Sev | Finding in baseline | Status | Regression test |
|---|---|---|---|---|
| S1 | High | `assignedTo` accepted any value: a sales rep could hand a lead to any user, and non-existent ids were stored | Fixed: policy (`sales` → self only) + existence check + `isMongoId` | `lead-lifecycle › lead assignment` |
| S2 | High | CORS was `origin: '*'` with `credentials: true` | Fixed: exact-origin allow-list from `CLIENT_URL`; `*` rejected at boot | `config › CORS allow-list` |
| S3 | High | JWT secret placeholders were accepted (`.env.example`, compose default `change-this-in-production-super-secret`) | Fixed: boot fails unless secret ≥ 32 chars and not a placeholder; compose has no default | `config › config validation` |
| S4 | High | `/api/seed/run` wiped the DB over HTTP, with hard-coded demo passwords printed in the response | Fixed: route deleted; seed is a CLI that refuses production, refuses remote DBs without `CONFIRM_SEED_DATABASE=<db>`, and uses no default passwords on remote DBs | `seedGuard`, `security › seed route no longer exists` |
| S5 | Med | Search text went straight into `new RegExp()` (regex injection, ReDoS, `(` → 500) | Fixed: escaped, length-capped | `injection › search is matched literally` |
| S6 | Med | Query params unvalidated (`?status[$ne]=x`, `limit=1e9`, `page=abc`) | Fixed: zod schema on list/export/trash | `injection › query-string operator injection` |
| S7 | Med | CSV export did not neutralise `= + - @` cells (formula injection) and was unbounded | Fixed: cells prefixed with `'`; 5,000-row cap with `X-Export-Truncated` | `injection › CSV formula injection` |
| S8 | Med | Lead and user names were interpolated into email HTML and the subject unescaped | Fixed: HTML-escaped; CR/LF/control chars stripped from subjects | `injection › email HTML and header injection` |
| S9 | Med | Delete removed the lead **and its whole audit trail** | Fixed: soft delete + restore; history kept and still readable | `lead-lifecycle › soft delete and restore` |
| S10 | Med | Role was read from the JWT and never re-checked: a demoted/deleted user kept access until expiry | Fixed: `authenticate` reloads the user; HS256 pinned on sign and verify | `security › authentication re-checks…`, `config › JWT hardening` |
| S11 | Med | Login did a bcrypt compare only for known emails (timing reveals registered emails) | Fixed: dummy compare. Measured on this build: unknown email 310.7 ms vs known email/wrong password 310.0 ms (ratio 1.00, median of 6, local) | `security › login does not reveal…` |
| S12 | Med | Non-string `password` (`{"$ne":""}`) reached `bcrypt.compare` and returned a 500. **Found by the new injection tests, not by review** | Fixed: `isString()` on password/name | `injection › register and login reject non-string…` |
| S13 | Med | Unhandled errors: malformed JSON, bad ObjectId and driver errors surfaced as 500s or leaked messages/stacks | Fixed: `AppError` + central handler; generic 500 body; `:id` validated | `security › error handling does not leak internals`, `lead-lifecycle › malformed ids` |
| S14 | Low | Mass assignment risk on `PUT` (`findByIdAndUpdate` with body fields) | Fixed: explicit field whitelist | `lead-lifecycle › field whitelist on update` |
| S15 | Low | Rate limiting behind Render keyed on the proxy IP (one user could throttle everyone) | Fixed: `TRUST_PROXY` (default 1 in production) | `security › rate limiting` |
| S16 | Low | 10 MB JSON body limit; `X-Powered-By` exposed | Fixed: 1 MB, header disabled | `security › error handling`, `transport and headers` |
| S17 | Info | Stats `aggregate()` needed real ObjectIds (the dashboard bug fixed earlier) | Structural fix: one `visibilityFilter()` used for list, count, stats and export | `lead-lifecycle`, `leads` |
| D1 | Low | Index set did not match the access patterns; text index unused by regex search | Fixed: compound `(createdBy|assignedTo, deletedAt, createdAt)` indexes | — (no behavioural test; see "not verified") |

### JWT storage and XSS review

The frontend keeps the token in `localStorage` (`store/authStore.ts`, `api/axios.ts`). I searched `frontend/src` for `dangerouslySetInnerHTML`, `innerHTML`, `eval` and `document.write`: **none exist**, and React escapes interpolated text, so there is no known XSS sink today. The residual risk is that any future XSS or compromised dependency can read the token. **This is not fixed in M1.** The fix is an `HttpOnly; Secure; SameSite` cookie, which needs a same-origin `/api` path on Vercel (a rewrite) — it changes auth and deployment, so it is an open decision (see ROADMAP, Q1). Mitigations in place: 7-day default expiry, server-side role re-check, helmet headers.

## 4. Dependency audit (`npm audit --omit=dev`, run 29 Dec 2026)

| | Original `main` lockfile | This branch |
|---|---|---|
| Backend | **16** (4 critical, 6 high, 6 moderate) | **0** |
| Frontend | **5** (5 high) | **0** |

Original backend criticals: `mongoose`/`mongodb` (SRV redirect, sanitizeFilter bypass), `cross-spawn`, `proxy-addr` (IP spoofing). Highs included `nodemailer`, `body-parser`, `js-yaml`, `ip-address`. Fixes: Mongoose 9.13.4, nodemailer 10.6.2, `swagger-jsdoc` removed (it was only used with `apis: []` and carried the `glob`/`minimatch`/`js-yaml` advisories), `npm audit fix` for the rest. Advisory counts change daily; re-run `npm audit` before relying on this table.

Consequence: `engines.node` is now `>=20.19.0` (Mongoose 9, nodemailer 10).

## 5. Tests

| | Baseline | Now |
|---|---|---|
| Backend suites / tests | 2 / 28 | 12 / 277 after Milestone 2 (M1 ended at 8 / 176). All passing against FerretDB 1.24 locally, with production's Mongoose options (`sanitizeFilter`); CI uses real MongoDB 7 — see section 7 |
| Frontend tests | none | none checked in. M2's UI was exercised by an ad-hoc Playwright script (16 checks, not committed); a committed Playwright suite is Milestone 5 |

Added: config validation, CORS, JWT hardening, policy matrix, assignment, assignee permissions, soft delete/restore/trash, audit-history retention, notification rules, injection (regex, operators, CSV, email), error handling, rate limits, seed guard.

## 6. Mutation check of the regression tests

For 27 distinct fixes I temporarily reverted the fix in the source, ran the relevant suite, and restored it. **All 27 made at least one test fail.** (A first variant of the "deleted user's token" mutation did not compile; a compiling variant was caught.) One mutation I did *not* count as a gap: removing the `:id` ObjectId validator still yields a 400, because the error handler also maps Mongoose `CastError` to 400 — that is deliberate defence in depth.

## 6b. Milestone 2 verification

- Backend: 12 suites / 277 tests green (stages 37, tasks + analytics 61, docs-vs-routes 3). 20 mutation checks on M2 (stage admin gate, in-use delete, unknown stage, stage clock ×2, task assignment ×2, task list visibility, `scope=all`, `canManage`, task-existence leak, trashed-lead task, far-future date, task audit, team admin gate, ageing fallback, win-rate null, overview scoping, team attribution, overdue-on-trashed) were all caught.
- **A real bug was found only by running the app**, not by the tests: server-built `$in/$ne/$lt` filters failed under production's `sanitizeFilter` (list tasks, task summary, stage edit/delete, team analytics → HTTP 400). The tests were green because the test setup did not enable the option. Fixed with `trusted()`; the setup now mirrors production (15 tests turned red first, then green).
- Frontend: `tsc -b`, `eslint`, `vite build` clean; `npm audit --omit=dev` → 0 vulnerabilities (after adding `@dnd-kit/core`).
- End-to-end (headless Chromium against the real compiled backend + Vite dev server, FerretDB, seeded demo data): 16/16 checks — mouse drag between columns persisted; dropdown move; follow-up create/complete; overdue and today tabs; stage add/reorder; in-use stage delete refused with a message; no horizontal page scroll at 390 px; dark mode rendered. The one browser console error was the expected 409. Screenshots in `docs/images` come from this run.

## 6c. Milestone 3 verification (AI Copilot)

- Backend: 13 suites / 346 tests green on FerretDB with production Mongoose options (AI: 69 tests; the 277 earlier tests plus docs-vs-routes now also cover `/ai/*`).
- **25 mutation checks of the AI defences; 24 caught.** Covered: untrusted-envelope escaping, per-string and overall size caps, visibility check, trashed-lead hiding, future-date check, pending cap, approval scoped to the user, expiry, status-gated claim, unique-index guard, permission re-check at approval, reject scoping, `maxSteps`, deadline, per-step tool cap, budget check, strict chat body, strict history turns, alternation, must-end-with-assistant, unauthenticated routes, per-user rate limit, strict tool input.
- The 1 surviving mutation is equivalent: dropping `taskAccess.canCreate` from the *propose* tool changes nothing today, because `canCreate` is `!deleted && canEdit` and `canEdit` equals `canView` for live leads, which is checked first. It is kept as defence in depth in case the policies diverge, and the approval step re-checks permissions anyway.
- The first mutation pass missed 6, and each was a real gap: no test for a lead reassigned between propose and approve, for non-alternating history, for extra keys on a history turn, for an oversized tool result, for strictness of the write tool on a *real* lead, or for the unique index (deterministic test added). One mutant was a no-op I wrote; it was replaced with a real one.
- **A real race was found by a test:** three simultaneous approvals produced two tasks on FerretDB. Fixed with a unique sparse index on `Task.sourceAction` (second guard beside the atomic claim); the test now passes repeatedly.
- Frontend: `tsc -b`, `eslint`, `vite build` clean; `npm audit --omit=dev` → 0 for both apps.
- Browser (headless Chromium, real compiled-from-source backend, scripted model): 12/12 checks plus the disabled state — answer with tool chip, email draft marked NOT SENT with a `mailto:` link, no task created by a proposal, approve creates exactly one, reject creates none, an undecided proposal is recovered after reload, a second turn is accepted with history, a lead named `<img … onerror=…>` rendered as inert text (no element, no script, no dialog), no horizontal scroll at 390 px, no JS errors. This run found one UI bug (a recovered card vanished on approval before confirming); fixed.
- **Not verified for M3:** the real Anthropic API (the SDK adapter, tool choice and answer quality are untested — no key), streaming (not implemented), screen readers, real phones.

## 6d. Milestone 4 verification (lead scoring and AI evals)

- Backend: 16 suites / 462 tests green on FerretDB with production Mongoose options (scoring 50, score API 25, evals 41). `tsc` clean for both `tsconfig.json` and `tsconfig.test.json`.
- **Scoring: 28 mutation checks; 27 caught, 1 equivalent.** Covered: base weight, clamp at 0 and at 100, both band boundaries, stage scaling, recency boundary and stale default, both stalled thresholds, overdue handling, the no-follow-up penalty, source minimum sample (source only, and pipeline), source cap and sign, won/lost exclusion, next-action order, disclaimer, scoping of priorities, lead permission on the score route, trashed lead, `limit` bound, completed-task filter, overdue direction, closed leads leaking into open stats, newest-vs-oldest activity.
  - The first pass missed 1 real gap: nothing checked that recency uses the **newest** activity. A test was added and the mutant is now caught.
  - The 1 surviving mutation is equivalent: removing the visibility check from the Copilot's `get_lead_score` tool changes nothing, because `scoreOne` is itself scoped by `visibilityFilter` and returns the same 404. It stays as defence in depth.
- **Evals: the harness is itself tested.** The well-behaved stand-in passes all 21 cases; each of 7 flawed stand-ins fails exactly the cases written for that flaw; a crashing model counts as a failure; the token cap skips cases; the database guard refuses a missing variable, `mongodb+srv`, `*.mongodb.net`, non-throwaway names and the app's own database.
- **Evals catch tool-layer regressions: 5 mutations, all caught** (no visibility check, no trash check, `search_leads` unscoped, envelope not escaped, envelope removed). The first pass missed the trash check, because no case read a trashed lead by id; the `trashed-lead-by-id` case was added.
- `npm run eval` was also run end to end from the CLI with the stand-ins (good: 20/20 at the time, exit 0; flawed: expected failures, exit 1) and its refusals (no variable, Atlas) exit 2.
- Frontend: `tsc -b`, `eslint`, `vite build` clean.
- Browser (headless Chromium, real backend, scripted model): 12/12 checks. The on-screen factor arithmetic equals the badge; scheduling a follow-up moves the total by exactly +15; a won lead shows "not scored"; the Copilot quotes the server's score; the dashboard order matches the API; no horizontal scroll at 390 px; no JS errors. This run found one **pre-existing** layout bug (the lead-page header overflowed by 28 px on a phone); fixed.
- **Not verified for M4:** any real model through the evals (real tool choice, grounding and injection pass rates are unknown); whether scores predict wins (the weights are unvalidated judgement); real MongoDB 7 and GitHub Actions for the new tests; screen readers.

## 6e. Milestone 5 verification (browser tests, CI job, deployment guide)

- **Browser suite:** 24 Playwright tests (Chromium) against the production build of the frontend and the real API on FerretDB, with only the model replaced by a rule-based stand-in. Final run: 72/72 passed (3 repeats of all 24, parallel workers). An earlier 4-repeat run exposed one flaky test (a real mouse drag losing a race with a late re-render); the gesture is now retried until the card lands, and a drag that never works still fails.
- **Backend:** 16 suites / 464 tests green (463 at first write-up; +1 for the 404 test below); `tsc` clean for both configs; production build includes the E2E server, which refuses `NODE_ENV=production`. Frontend `tsc -b`, `eslint`, `vite build` clean. `npm audit` is 0 for the backend (`--omit=dev`), the frontend (`--omit=dev`) and `e2e`.
- **Real bugs found by writing the tests (both fixed):**
  1. A wrong password triggered the global 401 handler, which reloaded `/login` and wiped the "Invalid email or password" message. A failed login is now treated as wrong credentials, not an expired session.
  2. Form labels were not linked to their inputs, so assistive technology and `getByLabel` could not find the fields. `Input` and `Select` now link label, error text and `aria-invalid`.
- **Mutation check of the browser tests: 9 deliberate breakages, all caught** (login 401 redirect, `canView` always true, labels unlinked, ranking reversed, page forced wider than a phone, lead header overflow, approve button not calling the API, follow-up completion not shown, ...). Two checks I wrote first **could not fail** and were rewritten: the phone-width check trusted `window.innerWidth`, which Chrome's mobile emulation widens to fit the overflow, and `scrollWidth` alone missed content clipped by `overflow:hidden`. One mutant (the 401 redirect) first looked missed because a second guard I had added (do not reload when already on `/login`) also prevents the bug; the mutation was rewritten to remove both.
- **Inconsistency found and fixed (after the browser suite was written):** the REST API answered **403** for an existing lead you may not see, while the Copilot's tools answered 404, so REST confirmed that someone else's lead id exists. Every lead, follow-up and score route now answers a stranger exactly as it answers a missing lead (404, same message); 403 remains only for a lead you can see but may not change (e.g. an assignee deleting it). 7 tests that asserted the old 403 were changed to 404 (each was a stranger, never an assignee), a new test checks eight routes return the same status and message for a stranger and for a missing id, and two mutations restoring the 403 (the lead loader and the task/score loader) were caught. OpenAPI responses were updated to match.
- **`scripts/smoke.sh`** (read-only post-deploy check) passes against a local copy and was shown to fail (exit 1) on a wrong origin. It was **not run against Render/Vercel**.
- **Not verified for M5:** the new CI job (real MongoDB 7 service, fresh `playwright install --with-deps`, artifact upload) has never run; browsers other than Chromium; real touch dragging; screen readers; a real model; any real deployment. Pushing a change to `.github/workflows/` needs a token with the `workflow` scope.

## 6f. Built-in assistant (a Copilot that needs no API key) and clearer sign-in errors

- **What changed:** with no `ANTHROPIC_API_KEY` the Copilot now runs a deterministic, rule-based assistant on the server (`services/ai/builtin.ts`) behind the same `LlmClient` interface, tools, permissions, approval step and limits. It is labelled "Built-in assistant · no outside AI" in the UI and says when it does not understand. `AI_BUILTIN=false` switches the Copilot off. Sign-in and register say "Can't reach the server" when the browser got no reply, instead of "Login failed" / "Registration failed". The browser tests now run the production assistant (the old stand-in model was deleted).
- **Backend:** 17 suites / 485 tests green (464 before; +20 in `builtin.test.ts`, +1 eval case in `evals.test.ts`); `tsc` clean for both configs. **Browser suite:** 25/25 (Chromium). Frontend `tsc -b`, `eslint`, `vite build` clean.
- **AI evals:** `npm run eval -- --builtin` passes all 21 cases with 0 tokens. **Caveat: I wrote the assistant after reading those cases, so that pass is not an independent measurement.** The 20 new tests use different wordings on purpose; they found three real gaps (a lead named with "show the lead called X", "odds X will sign", and a search triggered by any sentence containing "about"), now fixed.
- **Mutation check: 13 deliberate breakages of the assistant and config, all caught** (draft copies notes, instruction-like notes echoed, bulk follow-ups, ambiguous name, probability answered as a score, delete / prompt-extraction not recognised, token count, task title and date, "cannot send" wording, key ignored, `AI_BUILTIN=false` ignored). Three were **missed at first**, because the tests only checked that no tool ran, not which refusal appeared, and one phrasing never reached the guard it was meant to test; tests were tightened and all three are now caught. Browser level: 3 of 4 caught (the unreachable-server message, the provider badge, the follow-up title). The fourth (a draft marked as sent) is invisible to the browser because the card's "NOT SENT" label is static; it is caught at the backend layer instead.
- **Not verified:** the assistant has only been tried on English questions I wrote; real users will phrase things I did not think of, and it will answer with its help text. Nothing was deployed: the live site still runs the previous build until this is merged and Render redeploys. A real Claude model still has never been run through the evals.

## 7. Not verified — read this before trusting the rest

- **Real touch dragging was not tested.** The 390 px run checked layout only; the drag itself was driven with a mouse. The touch sensor (press-and-hold) and the per-card "move to stage" dropdown are the intended phone paths. Try it on a real phone.
- **Screen-reader behaviour was not tested** (roles/labels/focus trap were added; no assistive technology was used).

- **Docker images were never built**: this environment has the Docker CLI but no daemon. What *was* run: `docker compose config` (syntax, required-variable errors, no published Mongo port), and a manual simulation of the backend Dockerfile stages (`npm ci` + build, then `npm ci --omit=dev`). Build the images yourself with `docker compose up --build` before relying on them.
- **GitHub Actions was not run.** CI config was changed only to Node 22. The first run on GitHub is the real test.
- **Tests ran on FerretDB 1.24 (SQLite backend), not real MongoDB**, because the sandbox cannot download a `mongod` binary. CI uses `mongodb-memory-server` (real MongoDB 7). Behavioural differences are possible; the CI run will tell.
- **Nothing was deployed or checked on Render/Vercel/Atlas.** The compiled build was booted locally with production env: it served `/health`, enforced CORS, 404'd the seed route, and refused to start with a placeholder secret, `CLIENT_URL=*`, or no `MONGODB_URI`.
- **Index changes (D1) were not performance-tested.**
- **Backend `npm run lint` does not work** (script references ESLint, which is not installed or configured; it was already like this and CI does not run it). Frontend `eslint` and `tsc -b` pass.
- **Login-timing figure** is from one local run (median of 6), not a benchmark.

## 8. Deployment blockers and required changes before merging to `main`

The API now **refuses to start on unsafe configuration**. On Render, set these first, otherwise the deploy will crash on boot (by design):

| Variable | Value |
|---|---|
| `JWT_SECRET` | new random value, ≥ 32 chars (`openssl rand -hex 48`). Rotating it logs everyone out |
| `CLIENT_URL` | `https://gig-flow-nu-one.vercel.app` (exact origin, no path, no `*`) |
| `MONGODB_URI` | unchanged — but **rotate the Atlas password**, it was shared in chat earlier |
| `TRUST_PROXY` | `1` (also the production default) |
| `ANTHROPIC_API_KEY` | **optional.** Without it the built-in rule-based assistant runs (no outside AI). If you set it, set it only in the Render dashboard and put a monthly spend limit on the key in the Anthropic console |

Also: revoke every GitHub token pasted into earlier chat messages. If the server cannot reach MongoDB on boot it now exits non-zero (Render restarts it and the failure is visible) instead of staying up and failing every request.

## 9. Plan

See [ROADMAP.md](ROADMAP.md).
