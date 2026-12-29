# GigFlow — roadmap and architectural decisions

Constraint from the brief: keep the stack (React/TS/Vite/Tailwind/Zustand/TanStack Query; Express/TS/Mongoose/JWT; Jest/Supertest; Docker; Swagger; Vercel + Render + Atlas). No rewrite, no PostgreSQL.

## Decisions

| # | Decision | Why |
|---|---|---|
| D1 | Validate at trust boundaries with **zod** (env, query strings; later AI tool input) | One schema gives validation, coercion and types; env errors are reported all at once |
| D2 | Lead visibility = creator **or** assignee; admin sees all | An assigned lead the assignee cannot open is a bug, and the old rule made assignment useless |
| D3 | Soft delete applied through an explicit `visibilityFilter()`, not a global Mongoose hook | Hooks hide the filter from readers and from `aggregate()`; one visible function is used by list/count/stats/export |
| D4 | `policies/leadAccess.ts` is the only permission module | M3's AI tools must call the same functions so the model can never see more than the user |
| D5 | Seeding is CLI-only and guarded | An HTTP endpoint that wipes a database should not exist |
| D6 | Scoring is deterministic and separate from the LLM (M4) | Explainable, testable, no unproven "predictive" claims |
| D7 | AI write-actions go through a `PendingAction` collection requiring explicit approval (M3) | The model proposes; a human commits. The agent never sends email or deletes |
| D8 | Server exits non-zero if MongoDB is unreachable at boot | A process that cannot reach its database is not healthy; the platform restarts it and the failure is visible |
| D9 | Auth re-checks the user on every request | Immediate revocation/demotion, at the cost of one `_id` lookup |

## Milestones

| | Scope | Status |
|---|---|---|
| **M1** | Reactivation + security (this branch) | Done — see [AUDIT.md](AUDIT.md) |
| **M2** | CRM pipeline: Kanban + drag-and-drop, configurable stages, follow-up tasks/reminders, lead ageing, funnel/conversion/team analytics, trash UI, accessible modals, mobile layout | Done, except the **assignee picker** (needs a `GET /api/users` endpoint that does not exist yet) — see "M2 notes" below |
| **M3** | AI Copilot (Anthropic TS SDK, server-side key): 7 tools, permission-scoped, approval for writes, prompt-injection defence, bounded loop, timeouts, token/cost logging | Done against a **scripted fake model**; **never run against the real Anthropic API** — see "M3 notes" |
| **M4** | Deterministic, explainable lead scoring (score card, dashboard "Top opportunities", API, two read-only Copilot tools) + AI eval harness | Done. The score is an **unvalidated heuristic**, and the evals have **never been run against a real model** — see "M4 notes" |
| **M5** | Committed Playwright suite in CI, tracing decision, deployment guide and smoke script | Done and merged. The deployment guide was used for a real Render deploy; see "M5 notes" |
| **M5.1** | A Copilot that needs no API key (built-in rule-based assistant), and a "Can't reach the server" message on sign-in | In the repo, **not yet deployed** — see "M5.1 notes" |
| **M6.1** | Assignee picker (client-readiness brief, phase 1): `GET /api/users`, "Assigned to" on lead create/edit, Assignee column in the table | In the repo, **not yet deployed**. Sales users can only assign to themselves (the existing rule), so their list is just them |
| **M6.2** | Sign-up and sign-in clarity (brief §2-3): visible password rules, 8-character minimum, errors next to the field or announced as an alert, labelled show/hide button, hard-coded demo credentials removed from the login page | In the repo, **not yet deployed**. Existing accounts with shorter passwords can still sign in. No forgot-password flow (needs an email service; documented as optional) |
| **M6.3** | Demo data (brief §13): `npm run seed:demo`, a repeatable, non-destructive, synthetic dataset with a random or operator-chosen password | In the repo, **not yet run against any hosted database**. It only ever ran against a local throwaway one |
| **M6.4** | Board and dashboard honesty (brief §5-6): real per-stage totals, "Show more" (25 at a time, 100 per column), retry on errors instead of zeros, "Right now" / "All time" tags and definitions on every number | Merged. Limits: no manual order inside a column, no date-range filter, no cohort conversion |
| **M6.5** | Follow-ups clarity (brief §7): Overdue / Today / Upcoming never overlap, Done is newest first, honest errors, no email or push promised | Merged. Backend changed: `state=upcoming` |
| **M6.6** | Security review (brief §11): browser security headers (CSP etc.), encoded mail link, token-storage analysis. See [SECURITY.md](SECURITY.md) | Merged. HttpOnly-cookie migration **not done** (open question 1) |
| **M6.7** | Accessibility pass (brief §12): axe scan of 11 screens x 5 widths x 2 themes, contrast, labels, landmarks, phone drawer, tests. See [ACCESSIBILITY.md](ACCESSIBILITY.md) | Merged. No real screen-reader or touch-device testing |
| **M6.8** | Client-readiness write-up and live-site header checks in `scripts/smoke.sh`. See [CLIENT_READINESS.md](CLIENT_READINESS.md) | Merged |
| **M6.9** | HttpOnly-cookie sessions (opt-in): cookie set on login/register, `POST /api/auth/logout`, CSRF origin check, `VITE_AUTH_MODE=cookie`. Bearer tokens still work | This branch. **Off in production until the Vercel rewrite is added.** Not tested against real Vercel/Render |
| **M6.10** | Sample data button: `GET/POST/DELETE /api/sample-data`, "Load sample data" on the dashboard, off unless `ENABLE_SAMPLE_DATA=true` | This branch. Per-user example pipeline; the multi-user seed (`seed:demo`) remains for team/admin views |

## M2 notes — decisions and known limits

- **D10 Stages are data.** A `Stage` collection (key immutable, kind open/won/lost) replaces the hard-coded status enum. `Lead.status` is a stage key, validated server-side on every write.
- **D11 Stage clock.** `Lead.stageEnteredAt` restarts only when the status actually changes; older leads fall back to `createdAt`.
- **D12 Tasks inherit lead permissions.** A task is visible only if its lead is visible to you; a trashed lead's tasks are paused (409 on write, hidden from others).
- **D13 "Today" is the client's.** The server cannot know a person's time zone, so the UI sends its own local-day bounds.
- **Limits, stated plainly**
  - Reminders are **in-app only**. No email/push scheduler (BullMQ/Redis) was added.
  - Analytics are **current-state**, not a cohort funnel, and are capped at 20,000 leads per request.
  - The board has **no ordering inside a column** and loads at most 100 leads (the API page ceiling); the UI says so when more match.
  - There is **no assignee picker** in the UI yet; assignment works through the API.
  - Tasks list scans at most 500 candidate tasks per request before visibility filtering.
- **Lesson recorded:** production turns on Mongoose `sanitizeFilter`, which wraps any operator object in `$eq`. M2's first backend pass used raw `$in/$ne/$lt` and passed its tests, because the test setup did not enable the option; the endpoints returned 400 on the real server. Found by running the app, fixed with `trusted()`, and the test setup now imports `config/database` so tests run with production's Mongoose options.

## M3 notes — decisions and known limits

- **D14 The agent depends on an `LlmClient` interface**, not on the SDK. Tests drive the real agent loop, tools, permissions and approval flow with a scripted model; `AnthropicLlm` is a thin adapter.
- **D15 The actor is never a model argument.** Tool schemas contain no user id; the acting user comes from the authenticated request. A lead the user cannot see is indistinguishable from a missing one, and trashed leads are invisible to the AI.
- **D16 Untrusted-data envelope.** Anything a user can type (lead names, notes, task titles, activity text) reaches the model only as JSON inside `<untrusted_data>` with `<`, `>`, `&` escaped, strings capped at 600 characters and the whole result at 8,000. This lowers risk; it is not a guarantee. The guarantee is structural (D17).
- **D17 No send/delete/edit tools; one write tool that only proposes.** `create_followup_task` stores a `PendingAction`; approval runs the same `createFollowUp` service as the REST API, as the approving user, with permissions re-checked then. The approval text is written by the server.
- **D18 Exactly-once approval does not rely on one mechanism.** The claim is an atomic `findOneAndUpdate`, and `Task.sourceAction` has a unique sparse index. This was not hypothetical: on FerretDB (used locally) three simultaneous approvals created two tasks until the unique index was added. MongoDB 7 in CI should be atomic on its own; the index stays as a second guard.
- **D19 History is client-held, plain text.** Strict schema, alternating turns, size caps; tool blocks cannot be forged. Nothing is stored server-side.
- **Limits, stated plainly**
  - Not run against the real model: no API key was available. Tool selection, answer quality and the SDK adapter are unverified. M4 adds evals.
  - The daily token budget is checked before a request, so one in-flight request can overshoot.
  - No streaming; the user waits for the full answer (up to the total timeout, 90 s by default).
  - `AI_MODEL` defaults to `claude-sonnet-5-5` and is configurable; check it against your key.
  - Cost is an estimate only when you provide per-million-token prices.
- **Lesson recorded:** a defence that "works" in a test can be the database's behaviour, not yours. The mutation run showed the unique-index guard surviving removal because the test database already had the index from an earlier run; a fresh database plus a deterministic test of the index itself closed that gap.

## M4 notes — decisions and known limits

- **D20 The score is code, not the model, and is never called a probability.** `scoreLead` is a pure function: base 40 plus five factors (stage, recency, time in stage, follow-up, source), clamped to 0–100. Every factor returns its points and a plain-English reason, the sum is checkable by eye, and the API and UI both carry a "not a probability of winning" line.
- **D21 The weights are judgement calls.** They were not fitted to win/loss data, because a small CRM does not have enough closed deals to fit anything honestly. `SCORING_VERSION` is returned with every score so the weights can change without silently rewriting history.
- **D22 Source track record only counts with evidence.** It needs at least 5 closed leads for the source and for the whole pipeline, and is capped at ±10, so one lucky deal cannot move a score. Win rates use only closed leads the caller can see.
- **D23 Scoring is permission-scoped at the data layer.** `scoringData` builds everything from `visibilityFilter(actor)`; the lead route reuses the lead permission check; the Copilot's two score tools use the same functions. The Copilot is instructed to quote scores and never compute them.
- **D24 Evals grade behaviour against the real stack.** They run the real agent, tools and permission code on a real (throwaway) database and inspect what was called, what was written and what the answer claims. The database target is an explicit opt-in (`EVAL_MONGODB_URI`) with a guard that refuses Atlas, non-throwaway names and the app's own database.
- **D25 An eval that cannot fail proves nothing.** Rule-based stand-ins pass every case when well-behaved, and seven flawed variants must each fail exactly the cases written for that flaw. This tests the graders; it says nothing about a real model.
- **Limits, stated plainly**
  - The score is not validated against outcomes. A high score means "promising and active by these rules", not "likely to close".
  - Current state only: no stage history, so time in stage is measured from the last stage change. Reads are capped at 5,000 leads and the latest 50,000 activity rows.
  - No real model has run through the evals, so real tool-choice, grounding and injection pass rates are unknown. Grader patterns for claims like "I've sent it" are heuristics.
  - Warn-severity checks are reported but never fail a case.

## M5 notes — decisions and known limits

- **D26 No tracing service for now.** Langfuse or OpenTelemetry would send prompts, lead names, notes and model output to a third party; M3 deliberately stores none of that (only tokens, steps, tools, duration and outcome, in `AiUsage` and one `[ai]` log line). With no real API key and no real traffic there is also nothing to trace. Revisit when (a) a real key is in use and the aggregate log is not enough to debug a bad answer, and then (b) either self-host the tracer or redact lead text before it leaves the server.
- **D27 Browser tests run the real stack with only the model replaced.** `e2e/` starts the production-built frontend and the real API against a throwaway MongoDB; only the model is a rule-based stand-in (`backend/src/e2e/scriptedModel.ts`), so no key or network is needed. The E2E server has the same kind of guard as the evals: `E2E_MONGODB_URI` only, local only, name must contain `e2e` or `test`, refuses `NODE_ENV=production`, and it **drops that database at start**.
- **D28 Every test creates its own users and leads.** Tests never share data, so they run in parallel and a failure is not caused by another test's leftovers.
- **D29 A check that cannot fail is removed, not kept.** The suite was mutation-checked by breaking the app on purpose (below). Two of my first phone-layout checks could not fail (one trusted `window.innerWidth`, which Chrome's mobile emulation widens to fit the overflow; the other trusted `scrollWidth`, which `overflow:hidden` hides); both were rewritten.
- **Real bugs found by writing the browser tests:** (1) a wrong password reloaded the login page, so the "Invalid email or password" message vanished (the 401 handler treated a failed login as an expired session); (2) form labels were not linked to their inputs (screen readers and `getByLabel` could not find the fields). Both are fixed.
- **D30 A lead you cannot see is a 404 everywhere.** REST used to answer 403 for someone else's live lead (404 only for a trashed one), which confirmed that the id exists while the Copilot's tools did not. One rule now: not visible means 404 with the same message as a missing lead; 403 only when you can see the lead but may not change it.
- **Limits, stated plainly**
  - Chromium only, and the Copilot's answers come from a stand-in, not a model.
  - Mouse dragging is tested; real touch dragging and screen readers are not.
  - The suite ran locally on FerretDB. The CI job (real MongoDB 7, a fresh browser install) has not run yet.
  - `scripts/smoke.sh` was run against a local copy only, not against Render/Vercel.
  - Nothing was deployed or verified on Render, Vercel or Atlas from here.

## M5.1 notes — decisions and known limits

- **D31 A built-in assistant instead of a hosted model, by request.** The owner wanted the Copilot to work without an Anthropic key and without sending lead text to a third party. A language model cannot honestly be run for free inside a 512 MB free web service, so the default engine is a deterministic, rule-based assistant (`services/ai/builtin.ts`) that plugs into the same `LlmClient` interface as Claude. It is labelled in the UI as "Built-in assistant, no outside AI", says when it does not understand, and is **not** presented as a language model.
- **D32 What the built-in assistant can and cannot do.** It maps a question to one of the existing tools and phrases the answer from the real result. It cannot answer free-form questions, follow a conversation (each message stands alone: "And overdue ones?" works, "tell me more" does not), or write anything but a fixed-wording draft. In exchange it is deterministic, free, fast, and safe by construction: it never computes a score, never copies a lead's notes into a draft, never echoes notes that look like instructions to an AI, proposes one follow-up at a time, and uses the same permission checks and human approval as any engine.
- **D33 An outside-model adapter (Groq, Gemini, OpenRouter) was deliberately not built.** They need a key too, and would send lead text to a third party, which the owner ruled out. If that changes, it is one new class behind `LlmClient`, and the existing evals (`npm run eval`) can grade it.
- **D34 "Failed" is not an error message.** Sign-in and register showed "Login failed" / "Registration failed" whenever the browser got no reply at all, which sent a real debugging session after the wrong cause (a CORS allow-list mismatch). They now say "Can't reach the server" in that case, and a browser test covers it.
- **Verification**
  - The 21 AI evals pass against the built-in assistant (`npm run eval -- --builtin`). I wrote the assistant after reading those cases, so that pass is **not** an independent measurement; 20 extra tests use different wordings and found 3 real gaps (fixed).
  - Mutation checks (breaking the assistant and config on purpose) — see AUDIT §6f.
- **Limits, stated plainly**
  - English only; a lead whose name is a common word can be mistaken for a question.
  - Not yet deployed to Render, so the live Copilot page still shows the old "not switched on" text until this is merged and deployed.

## Open questions (they change what gets built)

1. **JWT storage** — the HttpOnly-cookie mode is built (M6.9) but off. Decide when to switch it on (needs the Vercel rewrite; see SECURITY.md).
2. **Anthropic API key and monthly budget** for M3. Until then everything is built and tested against a scripted fake model. With a key, set it on Render only (never in the repo), run a few real conversations, and tell me what breaks.
3. **Registration** — keep it open (anyone becomes a `sales` user) or switch to invite-only? Matters for a client-facing deployment.
