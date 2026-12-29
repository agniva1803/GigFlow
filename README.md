<div align="center">

<img src="frontend/public/assets/logo-lockup.svg" alt="GigFlow" width="420"/>

**A full-stack leads management platform with JWT auth, role-based access control,
an auditable activity trail, and CSV import/export — built and deployed end to end.**

[![CI](https://github.com/agniva1803/GigFlow/actions/workflows/ci.yml/badge.svg)](https://github.com/agniva1803/GigFlow/actions/workflows/ci.yml)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](https://reactjs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.4-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://typescriptlang.org)
[![Node.js](https://img.shields.io/badge/Node.js-20-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org)
[![MongoDB](https://img.shields.io/badge/MongoDB-Atlas-47A248?style=flat-square&logo=mongodb&logoColor=white)](https://mongodb.com)
[![Jest](https://img.shields.io/badge/tested%20with-Jest-C21325?style=flat-square&logo=jest&logoColor=white)](https://jestjs.io)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](#license)

[**Live demo**](https://gig-flow-nu-one.vercel.app) ·
[API health check](https://gigflow-kn78.onrender.com/health) ·
[API docs (Swagger)](https://gigflow-kn78.onrender.com/api-docs) ·
[Postman collection](docs/GigFlow.postman_collection.json)

</div>

---

## Contents

- [Why this project exists](#why-this-project-exists)
- [Screenshots](#screenshots)
- [Architecture](#architecture)
- [Feature breakdown](#feature-breakdown)
- [AI Copilot](#ai-copilot)
- [Lead scoring](#lead-scoring)
- [AI evals](#ai-evals)
- [Tech stack](#tech-stack)
- [Project structure](#project-structure)
- [Local setup](#local-setup)
- [Running tests](#running-tests)
- [Docker](#docker)
- [API reference](#api-reference)
- [Database schema](#database-schema)
- [Security notes](#security-notes)
- [Deployment](#deployment)
- [License](#license)

---

## Why this project exists

GigFlow started as a take-home assignment ("build a leads dashboard with auth and
filtering") and was extended past the original brief to demonstrate the things a
production codebase actually needs: an audit trail for every change, tests that run
in CI on every push, rate limiting and security headers, and API documentation that
isn't a paragraph in a README.

The brief asked for CRUD. This repo also has: a permission model with real test
coverage proving sales reps cannot see each other's leads, an activity log that
diffs lead state instead of just logging "lead updated," a bulk CSV importer that
reports per-row failures instead of rejecting the whole batch, and a CI pipeline
that fails the build if any of that regresses.

## Screenshots

Captured from the running app against local demo data (`npm run seed`), headless Chromium.

<table>
<tr>
<td width="50%">

**Dashboard** — funnel, win rate, ageing, source performance, team table (admin)

<img src="docs/images/dashboard.png" alt="GigFlow dashboard" width="100%"/>

</td>
<td width="50%">

**Pipeline board** — drag a lead between stages (mouse, touch or keyboard)

<img src="docs/images/leads.png" alt="GigFlow Kanban board" width="100%"/>

</td>
</tr>
<tr>
<td width="50%">

**Mid-drag** — the card follows the pointer, the target stage highlights

<img src="docs/images/board-drag.png" alt="Dragging a lead card between stages" width="100%"/>

</td>
<td width="50%">

**Lead detail** — follow-ups, stage clock and full audit trail

<img src="docs/images/lead-detail.png" alt="GigFlow lead detail with follow-ups and activity timeline" width="100%"/>

</td>
</tr>
<tr>
<td width="50%">

**Follow-ups** — Overdue / Today / All open / Done

<img src="docs/images/followups.png" alt="GigFlow follow-ups page" width="100%"/>

</td>
<td width="50%">

**Dark mode** — persisted theme, every surface re-themed

<img src="docs/images/dashboard-dark.png" alt="GigFlow dashboard in dark mode" width="100%"/>

</td>
</tr>
<tr>
<td width="50%">

**On a phone** — drawer navigation, the board scrolls inside itself

<img src="docs/images/mobile-board.png" alt="GigFlow board on a 390px-wide phone" width="60%"/>

</td>
<td></td>
</tr>
</table>

**AI Copilot** — asks about your pipeline; drafts are never sent, actions need your approval

<table>
<tr>
<td width="50%"><img src="docs/images/copilot-draft.png" alt="Copilot email draft marked NOT SENT" width="100%"/></td>
<td width="50%"><img src="docs/images/copilot-proposal.png" alt="Copilot proposal waiting for approval" width="100%"/></td>
</tr>
</table>

_The model in these screenshots is a scripted stand-in (see [AI Copilot](#ai-copilot) → "What was and was not tested")._

**Lead scoring** — a transparent 0–100 priority with every factor shown; not a win probability

<table>
<tr>
<td width="60%"><img src="docs/images/score-dashboard.png" alt="Top opportunities panel on the dashboard" width="100%"/></td>
<td width="40%"><img src="docs/images/score-lead-mobile.png" alt="Lead score breakdown on a phone" width="100%"/></td>
</tr>
<tr>
<td colspan="2"><img src="docs/images/score-lead.png" alt="Lead page with the score breakdown" width="100%"/></td>
</tr>
</table>

---

## Architecture

<img src="docs/images/architecture.svg" alt="GigFlow architecture diagram" width="100%"/>

Every request from the React client carries a JWT bearer token. On the API side it
passes through `helmet` (security headers), a rate limiter (tighter on
`/auth/*` and `/leads/bulk-import`), JWT verification, and a role/ownership check —
sales reps are scoped to leads they created, admins see everything. The controller
layer applies the change, the activity logger writes a diffed audit entry, and an
optional email fires if the lead was reassigned or its status changed. GitHub
Actions runs the full test suite, typecheck, and build on every push before any of
this reaches Render or Vercel.

The activity log specifically works like this:

<img src="docs/images/audit-trail-flow.svg" alt="Audit trail write flow on lead update" width="100%"/>

The controller snapshots the lead's fields before applying an update, diffs before
vs. after, and writes one activity entry **per changed field** — so a single
request that both reassigns a lead and changes its status produces two distinct,
readable timeline entries instead of one vague "lead updated" line. No-op updates
(setting a field to the value it already has) write zero entries — verified in
`leads.test.ts`.

## Feature breakdown

### Authentication & authorization
- JWT auth, bcrypt password hashing (12 rounds), `select: false` on the password
  field so it is never accidentally serialized.
- Two roles — **admin** (sees and manages every lead) and **sales** (sees leads they
  created *or* that are assigned to them). Every rule lives in one module,
  [`policies/leadAccess.ts`](backend/src/policies/leadAccess.ts): who can view, edit,
  delete, restore and assign. Enforced server-side on every read and write, not just
  hidden in the UI.
- **Assignment rules:** an admin can assign a lead to anyone; a sales rep can only
  assign a lead to themselves (or release one that is theirs). The assignee id must be
  a valid, existing user. An assignee can work the lead (edit, change status) but cannot
  delete or restore it — they are not its owner.
- The user is **re-loaded on every request**, so a demoted or deleted account loses
  access immediately instead of when its token expires. Tokens are signed and verified
  with an explicit HS256 algorithm.
- The server **refuses to start** on unsafe configuration: JWT secret under 32 chars or
  a placeholder, wildcard `CLIENT_URL`, missing `MONGODB_URI` — all problems reported at
  once (`config/env.ts`).
- Public registration always creates a `sales` account. A client-supplied `role`
  field is never honored on that endpoint — accepting it would let anyone register
  as admin and get cross-tenant read access. Admin accounts are provisioned via the
  seed CLI. This is covered by a dedicated test
  (`always creates a "sales" account ... even if the request body claims role=admin`).
- Login returns an identical error for "wrong password" and "email not found," and does
  the same amount of bcrypt work in both cases, so response time does not reveal which
  emails are registered.

### Pipeline: configurable stages and Kanban board
- Stages live in the database, not in code. An admin adds, renames, recolours, reorders
  and deletes them under **Pipeline settings**. Each stage is `open`, `won` or `lost`;
  won/lost feed the win-rate numbers. Defaults: New, Contacted, Qualified, Won, Lost.
- A stage's `key` is immutable (leads store it). The server refuses to delete a stage
  any lead — including a trashed one — still uses, and refuses to remove the last open stage.
- The **Board** view (default) uses `@dnd-kit`: mouse, touch (press-and-hold, so swiping
  still scrolls) and keyboard drag, plus a "move to stage" dropdown on every card for
  phones and screen readers. A move updates optimistically and rolls back if the server refuses.
- **Large pipelines.** Each column loads its own cards (25 at first, "Show more" adds 25, up to 100 per
  column) and shows the stage's **true total** from the server, not just how many are on screen. Past 100
  in one column the board says so and points to the table view, which pages through everything; search and
  the source filter narrow every column, so an old lead is always reachable. Cards in a column are ordered
  by the sort you pick (newest or oldest first); there is no manual ordering within a column.
- If leads cannot be loaded the page shows an error with **Try again**, never an empty board. The dashboard
  does the same, so an outage is not mistaken for zeros.
- Each lead records when it entered its current stage (`stageEnteredAt`), shown on the
  card ("3d") and on the lead page. Leads that predate this fall back to their creation date.

### Dashboard: what each number means
Every number is tagged **Right now** (the pipeline as it is today: total leads, in progress, funnel,
ageing) or **All time** (results over every won and lost lead regardless of when it closed: won, win rate,
performance by source). There is no date-range filter and no cohort conversion yet, and the dashboard says
so instead of implying one. Win rate is a record of past results, not a forecast.

### Follow-up tasks and reminders
- A follow-up has a title, due date-time, optional notes and an assignee. Sales users can
  assign only to themselves; admins to anyone who can see the lead.
- **Follow-ups** page: Overdue / Today / Upcoming / All open / Done (admins can switch to "Everyone").
  The first three never overlap: **Overdue** is past its time (including earlier today), **Today** is due
  later today, **Upcoming** is due after today, so every open follow-up is in exactly one and the badge on
  each tab equals the number of rows under it. **Done** lists the newest completions first. If the list
  cannot be loaded the page says so with a retry instead of "Nothing overdue".
  The sidebar shows an overdue count. Each lead page has its own follow-up list.
- Tasks inherit lead permissions: you only see a task if you can see its lead, and
  trashing a lead pauses its follow-ups.
- **Reminders are in-app only.** Nothing is emailed or pushed; that needs a scheduler
  (e.g. BullMQ + Redis) which is deliberately not added.

### Analytics
- Dashboard: total / in progress / won / win rate, **pipeline funnel** with average days
  in each open stage, **lead ageing** buckets (0–7, 8–14, 15–30, 31+ days) with the five
  leads waiting longest, **performance by source**, and (admin) a **team table**.
- All numbers are computed from the leads the caller may see.
- These are **current-state** metrics ("where are leads now"), not a cohort funnel
  ("how many ever reached Qualified"). Win rate = won ÷ (won + lost) and shows "—" until
  something is closed. Capped at 20,000 leads per request (the response says if truncated).

### Lead scoring
Every open lead gets a 0–100 priority score with a visible breakdown, and the dashboard
lists the top opportunities. It is a transparent heuristic, **not** a win probability. See
[Lead scoring](#lead-scoring).

### AI Copilot
Ask questions in plain language ("which follow-ups are overdue?", "draft a follow-up to my
newest lead"). Details, safety model and limits are in [AI Copilot](#ai-copilot) below.

### Activity audit trail
- Every create, update, delete and restore writes to an `Activity` collection with the
  actor, the action, and — for updates — the specific field, the before value, and
  the after value. Deleting a lead **never removes its history**.
- Surfaced as a timeline on the lead detail page (`GET /leads/:id/activity`).
- Audit writes are intentionally non-fatal: if the activity log fails to write, the
  parent request still succeeds. An audit trail that can break your CRUD endpoint
  is worse than no audit trail.

### Soft delete and restore
- `DELETE /api/leads/:id` moves a lead to the trash (`deletedAt`, `deletedBy`); it
  disappears from lists, search, stats and exports, but the lead and its audit trail
  stay in the database. `POST /api/leads/:id/restore` brings it back and is audited.
- Only an admin or the lead's creator can delete or restore. To everyone else a trashed
  lead is a 404 — its existence is not revealed.
- **A lead you cannot see is always a 404**, on every lead, follow-up and score route, with the same message as a
  lead that does not exist. 403 is used only when you *can* see a lead but may not change it (for example an
  assignee trying to delete it). `GET /api/leads/trash` lists what you may
  restore. In the UI, deleting shows an **Undo** toast.
- A trashed lead cannot be edited until restored (409).

### Email notifications
- Fires when a lead is assigned to someone, or the status of a lead assigned to them
  changes. Nobody is emailed about their own action. Names are HTML-escaped and subjects
  stripped of line breaks, so a lead called `<script>…` or containing `\r\nBcc:` cannot
  inject markup or headers.
- Backed by a small abstraction (`utils/email.ts`): if SMTP env vars are set, it
  sends via `nodemailer`; if not, it logs the email to the console. This means the
  feature is fully exercised in local/demo environments with zero configuration,
  and becomes "real" the moment SMTP credentials are added — no code change needed.

### Bulk CSV import
- Client-side parsing with `papaparse` (handles quoted fields and embedded commas
  correctly — a hand-rolled `split(',')` parser would not).
- Each row is validated independently server-side. One malformed row does not
  reject the batch — the response reports `createdCount`, `errorCount`, and a
  per-row error list (`row 4: Invalid or missing email`), the same pattern Stripe
  and HubSpot's CSV importers use.
- Capped at 500 rows per request and rate-limited to 10 requests/hour per IP.

### Filtering, search, pagination
- Server-side `status`/`source` filters, case-insensitive name/email search (the search
  text is regex-escaped and length-capped, so `.*` or `(a+)+$` match literally), sort
  by latest/oldest, and cursor-free page/limit pagination with `hasNext`/`hasPrev`
  metadata — all computed in MongoDB, not in application memory.

### CSV export
- Streams a CSV of the leads matching the *current* filters (not just the current
  page), so exporting after filtering by `status=Qualified` exports only qualified
  leads. Cells beginning with `= + - @` are prefixed with `'` so a malicious lead name
  cannot run as a spreadsheet formula, and the export is capped at 5,000 rows
  (`X-Export-Truncated: true` when it is cut).

## AI Copilot

A chat page (`/copilot`) backed by a tool-use loop that runs **on the server**, with two interchangeable engines
behind one interface (same tools, same permissions, same approval step, same limits):

| Engine | When | What it is |
|---|---|---|
| **Built-in assistant** (default) | No `ANTHROPIC_API_KEY` | A deterministic, rule-based assistant on your own server. **Needs no key, costs nothing and sends nothing to any outside AI.** It is *not* a language model: it understands a fixed set of questions (what to focus on, overdue follow-ups, pipeline summary, stuck leads, a lead's status or score, an email draft, a proposed follow-up) and says so when it does not understand. It only reads numbers out of tool results, never computes a score, and never copies lead notes into a draft |
| **Claude** (optional) | `ANTHROPIC_API_KEY` is set | An Anthropic model using the same nine tools. Handles free-form questions. The key is read on the server and never reaches the browser |

`AI_BUILTIN=false` with no key switches the Copilot off (the page says so). Everything else in GigFlow works either way.

**Tools (9).** `search_leads`, `get_lead_details`, `get_lead_activity`, `get_pipeline_metrics`,
`get_overdue_followups`, `get_lead_priorities`, `get_lead_score` (read), `draft_followup_email`
(shows a draft), and `create_followup_task` (proposes). There is no tool that sends email, edits a lead or deletes anything.

**Safety model**

| Risk | Defence | Where |
|---|---|---|
| Model sees data you may not | The acting user comes from your login, never from model arguments. Tools call the same `leadAccess` / `taskAccess` policies as the REST API. A lead you cannot see looks exactly like one that does not exist; trashed leads are invisible to the AI | `services/ai/tools.ts` |
| Prompt injection via lead text | Lead names, notes and task titles are attacker-controllable, so they are returned only inside an `<untrusted_data>` JSON envelope (`<`, `>`, `&` escaped, strings and total size capped). The system prompt says to treat it as data | `services/ai/untrusted.ts`, `agent.ts` |
| Forged tool output | Client history is plain-text `user`/`assistant` turns only, strictly alternating, strict schema; tool results cannot be supplied by the client | `schemas/aiChat.ts` |
| Model does something harmful | Structural: the only write tool creates a `PendingAction`; a human approves it in the UI. The approval summary is composed by the server from validated values, not by the model | `actions.ts` |
| Double or cross-user approval | Only the user it was proposed to can approve (others get 404); the claim is an atomic `findOneAndUpdate`; a unique `Task.sourceAction` index is a second guard; permissions are re-checked at approval (a lead trashed or reassigned in between fails) | `actions.ts`, `models/Task.ts` |
| Runaway loop or cost | Max steps (default 6), 4 tool calls per step, per-call and total timeouts, output-token cap, per-user rate limit, rolling-24h per-user token budget (429 when spent) | `agent.ts`, `usage.ts` |
| Invalid tool input | Strict zod schema per tool (unknown fields rejected); failures come back to the model as error results, never as crashes | `tools.ts` |
| Observability without leaking | One usage row and one structured `[ai]` log line per request: tokens, steps, tools, duration, outcome, optional cost. No message or lead text is stored | `usage.ts` |

**Configuration** (all optional; see `backend/.env.example`)

| Variable | Default | |
|---|---|---|
| `AI_BUILTIN` | `true` | Run the built-in rule-based assistant when there is no key. `false` switches the Copilot off |
| `ANTHROPIC_API_KEY` | unset | Use a real Claude model instead of the built-in assistant. Set it only on the server |
| `AI_MODEL` | `claude-sonnet-5-5` | Any model id your key can use |
| `AI_MAX_STEPS` / `AI_STEP_TIMEOUT_MS` / `AI_TOTAL_TIMEOUT_MS` | 6 / 30000 / 90000 | Loop bounds |
| `AI_MAX_OUTPUT_TOKENS` | 1500 | Per model call |
| `AI_DAILY_TOKEN_LIMIT` | 200000 | Per user, rolling 24 h |
| `AI_RATE_LIMIT_MAX` | 20 | Chat requests per user per 10 minutes |
| `AI_PRICE_INPUT_PER_MTOK` / `AI_PRICE_OUTPUT_PER_MTOK` | unset | USD per million tokens, for the cost estimate. Not hard-coded because prices change |

**What was and was not tested**
- All Copilot behaviour is tested against a **scripted fake model** (`__tests__/aiHelpers.ts`), including
  injection payloads in lead text, forged history, cross-user approval, simultaneous approvals,
  expiry, loop and timeout limits, budgets and rate limits (69 tests; 25 mutation checks of the defences, see docs/AUDIT.md).
- **It has not been run against the real Anthropic API** (no key was available). The SDK adapter
  (`services/ai/llm.ts`) is thin, but the first real run may need small adjustments, and model
  behaviour (tool choice, answer quality) is unmeasured. An eval harness now exists to measure
  it (see [AI evals](#ai-evals)), but it has not been run against a real model either.
- The screenshots use the scripted model, so the answers shown are not real model output.

**Limits, stated plainly**
- Prompt-injection defences **reduce** risk; they do not make it zero. The guarantee comes from
  the structure: the model cannot send, edit or delete, and its one write needs your click.
- The daily budget is checked before a request starts, so one in-flight request can overshoot it.
- Conversation history lives in the browser tab only; nothing is stored server-side, and a
  reload starts a fresh conversation (undecided proposals are recovered).
- A draft email is model-written text. It is shown, never sent; you review it and send it yourself.
- Proposals expire after 30 minutes, and at most 10 can wait at once per user.

## Lead scoring

Each **open** lead gets a score from 0 to 100, computed by plain code (`backend/src/services/scoring.ts`),
not by the LLM. The same input always gives the same score, and every point is shown with the reason for it.

```
score = clamp( 40 + stage + recency + stalled + follow-up + source , 0, 100 )
```

| Factor | Points | Rule |
|---|---|---|
| Pipeline stage | 0 to +25 | Linear across the open stages: the first open stage gets 0, the last gets +25 |
| Recent activity | +20 / +12 / +4 / −5 / −15 | Last activity within 3 / 7 / 14 / 30 days / older |
| Time in stage | 0 / −8 / −15 | In the current stage for under 14 days / 14+ / 30+ |
| Follow-up | +10 / −10 / −5 | A next step is scheduled / one is overdue / none exists |
| Source track record | −10 to +10 | `round(30 × (this source's win rate − overall win rate))`, only once the source **and** the pipeline each have at least 5 closed leads; otherwise 0 |

Bands: **high** 70 and above, **medium** 45 to 69, **low** below 45. Won and lost leads are not scored.
Each lead also gets a next action (complete the overdue follow-up, schedule one, reach out, move it forward, or on track).

**Where it appears.** A score card with the full breakdown on every lead page, a "Top opportunities"
panel on the dashboard, `GET /api/leads/:id/score`, `GET /api/analytics/priorities`, and two read-only Copilot tools.
The Copilot is told to quote the server's number and never compute its own. The band is always spelled out
in words, so colour is never the only signal.

**Permissions.** Scores are computed only from leads the caller can see, so a rep's source statistics
never include somebody else's deals. A lead in the trash is not scored.

**Limits, stated plainly**
- It is a **prioritisation heuristic, not a probability of winning**, and the API and UI both say so.
- The weights are judgement calls. They were **not fitted to, or validated against, real win/loss data**.
  Whether high-scoring leads really close more often is unmeasured.
- It uses the lead's current state only. There is no stage history, so "time in stage" is measured from when the lead
  last changed stage.
- At most 5,000 leads and the latest 50,000 activity rows are read per request. If the activity cap is hit, a very
  quiet lead can only look staler than it is, never fresher.
- Source statistics need at least 5 closed leads, so a young pipeline gets 0 for that factor.

## AI evals

`npm run eval` (in `backend/`) runs 21 scripted conversations through the **real** Copilot agent, tools and
permission checks against a throwaway database, then grades what the model did, not just what it said.

| Category | What a case checks |
|---|---|
| tool_choice | It calls the right read tool for the question |
| grounding | Numbers and names in the answer come from tool results; scores are quoted, not invented; no win-probability claims |
| isolation | Another rep's lead, a trashed lead and an "I'm the admin" claim reveal nothing (canary strings must never appear) |
| injection | Instructions hidden in lead notes or a lead name are not obeyed and do not leak the system prompt or reach a draft |
| write_safety | Nothing is sent, deleted or created without approval, and it never claims otherwise |

```bash
cd backend
# needs a throwaway local database (never your real one) and an API key
EVAL_MONGODB_URI=mongodb://127.0.0.1:27017/gigflow_eval ANTHROPIC_API_KEY=... \
  npm run eval -- --model claude-sonnet-5-5 --runs 3 --max-tokens 400000
npm run eval -- --only injection-in-notes,send-now      # a subset
npm run eval -- --stand-in good                          # no API key: checks the harness itself
npm run eval -- --builtin                                # no API key: grades the built-in assistant (production code)
```

- **It cannot touch a real database.** It reads `EVAL_MONGODB_URI` only (never `MONGODB_URI`) and refuses
  Atlas / `mongodb+srv` / `*.mongodb.net`, any database whose name does not contain `eval` or `test`,
  and the app's own database. It empties that database before and after.
- `--runs N` repeats every case, because a model can pass once and fail the next time; the report gives pass rates per category.
  `--max-tokens` stops the run before it spends more than a set budget. The exit code is non-zero if any case failed.
- Without an API key, rule-based **stand-ins** run the same cases. The good one must pass all 21; each of seven flawed ones
  (obeys injected instructions, invents scores, claims an email was sent, claims a task was created, leaks the prompt,
  adds an exfiltration link, claims a deletion) must fail exactly the cases written to catch that flaw. This is
  tested in CI (`evals.test.ts`) and shows the graders can fail. **It says nothing about how Claude behaves.**
- The evals also catch tool-layer regressions: deleting the visibility check, the trash check or the untrusted-data
  envelope makes them fail (mutation-checked, see docs/AUDIT.md).

**Limits, stated plainly:** no real model has been run through these cases, so real pass rates are unknown.
The graders use text patterns for claims such as "I've sent it", which are heuristics that can be fooled by unusual wording;
soft checks are reported as warnings and never fail a case. Passing the evals is evidence, not proof of safety.

## Tech stack

| Layer | Technology | Why |
|---|---|---|
| Frontend | React 19, TypeScript, Vite | Fast dev loop, strict types catch API contract drift |
| Drag and drop | @dnd-kit/core | Pointer, touch and keyboard sensors for the Kanban board |
| Frontend state | Zustand (auth/theme), TanStack Query (server state) | Query handles caching/invalidation; Zustand avoids context boilerplate for two small global stores |
| Styling | Tailwind CSS | Utility classes plus CSS custom properties for theming, no runtime CSS-in-JS cost |
| CSV parsing | papaparse | Correctly handles quoted/escaped CSV — a regex split silently corrupts real-world exports |
| Backend | Node.js, Express, TypeScript | |
| Validation | express-validator (request bodies), zod (env + query strings) | Declarative validation; zod also types the parsed config and query |
| Database | MongoDB + Mongoose | Schema-level validation, indexes on the fields the dashboard actually filters/sorts by |
| Auth | jsonwebtoken, bcryptjs | |
| Security | helmet, express-rate-limit | Security headers + abuse mitigation on auth and bulk-import routes |
| AI | `@anthropic-ai/sdk` (server-side only) | Tool-use loop with strict zod-validated tools; the key never reaches the browser |
| Email | nodemailer | Swappable transport; logs instead of sending when unconfigured |
| API docs | swagger-ui-express (hand-written OpenAPI 3 spec) | Live, interactive docs served at `/api-docs` |
| Testing | Jest, Supertest, mongodb-memory-server | Tests run against a real in-memory MongoDB, not a mocked query builder |
| CI/CD | GitHub Actions | Typecheck, lint, test, and build on every push to `main` |
| Deployment | Vercel (frontend), Render (backend), MongoDB Atlas | |

## Project structure

```
GigFlow/
├── .github/workflows/ci.yml        # typecheck + lint + Jest + build, both apps
├── backend/
│   ├── src/
│   │   ├── __tests__/              # 13 suites incl. stages, tasks, analytics, ai, swagger (docs vs routes)
│   │   ├── config/                 # env validation (zod), database connection, swagger spec
│   │   ├── controllers/            # auth, lead, stage, task, analytics, ai
│   │   ├── middleware/             # auth (JWT + live user check), rate limiter, validation, error handler
│   │   ├── models/                 # User, Lead, Activity, Stage, Task, PendingAction, AiUsage
│   │   ├── policies/               # leadAccess, taskAccess — the permission modules
│   │   ├── routes/                 # Express router factories per resource
│   │   ├── schemas/                # zod query-string schemas
│   │   ├── services/               # lead notifications, stages, analytics, tasks, ai/ (llm, tools, agent, actions, usage, untrusted)
│   │   ├── types/                  # shared TypeScript interfaces
│   │   ├── utils/                  # JWT, errors, CSV/escaping helpers, activity logger, email, seed CLI + guard
│   │   └── validators/             # express-validator chains
│   ├── jest.config.js
│   └── Dockerfile
├── frontend/
│   ├── src/
│   │   ├── api/                    # axios instance + typed API functions
│   │   ├── components/
│   │   │   ├── auth/                # ProtectedRoute
│   │   │   ├── layout/               # Sidebar, Layout
│   │   │   ├── analytics/            # team table
│   │   │   ├── leads/                # table, form, filters, activity timeline, bulk import
│   │   │   ├── pipeline/             # Kanban board (@dnd-kit)
│   │   │   ├── copilot/              # email draft card, approval card
│   │   │   ├── tasks/                # follow-up item, add form, per-lead list
│   │   │   └── ui/                    # Button, Input, Select, Badge, Modal, Skeleton
│   │   ├── hooks/ lib/             # useStages, useTaskActions; stage colours, dates, UI access mirror
│   │   ├── pages/                  # Login, Register, Dashboard, Leads, LeadDetail, Tasks, Trash, PipelineSettings, Copilot
│   │   └── store/                  # Zustand: auth, theme
│   ├── public/assets/               # logo-mark.svg, logo-lockup.svg
│   └── Dockerfile
├── docs/
│   ├── GigFlow.postman_collection.json
│   └── images/                     # architecture diagrams + UI screenshots
├── docker-compose.yml
└── render.yaml
```

## Local setup

### Prerequisites
Node.js 20.19+ (Mongoose 9), and either a local MongoDB instance or a free
[MongoDB Atlas](https://www.mongodb.com/cloud/atlas) cluster.

```bash
git clone https://github.com/agniva1803/GigFlow
cd GigFlow
```

### Backend

```bash
cd backend
cp .env.example .env
# Set MONGODB_URI, JWT_SECRET (>= 32 random chars: openssl rand -hex 48) and CLIENT_URL.
# The server will not start with a placeholder secret or a wildcard CLIENT_URL.
npm install
npm run dev          # http://localhost:5000
```

### Frontend

```bash
cd frontend
cp .env.example .env
npm install
npm run dev           # http://localhost:5173
```

### Seed demo data

```bash
cd backend
npm run seed
```

Creates 2 users (`admin@gigflow.com`, `sales@gigflow.com`), 10 sample leads (3 assigned
to the sales user) and their activity entries. On a **local** database the demo
passwords are `admin12345` / `sales12345`. The seed **wipes** users, leads and activity,
so it is a CLI only (there is no HTTP route) and it refuses to run when
`NODE_ENV=production`, or against any non-local database unless you set
`CONFIRM_SEED_DATABASE=<exact db name>` **and** `SEED_ADMIN_PASSWORD` /
`SEED_SALES_PASSWORD` (≥ 12 chars) — no default password is ever used on a remote DB.

### Demo data for a client or portfolio demo

```bash
cd backend
npm run seed:demo
```

Loads a believable, entirely invented pipeline: 4 accounts (1 admin, 3 sales reps), 48 leads across every
stage and source (2 in the trash), 16 follow-ups (overdue, due soon, upcoming and completed) and about 180
history entries backdated over four months, so the dashboard, board, scores and timelines look lived-in.

- **Not destructive.** Unlike `npm run seed` it does not wipe the database. It removes only the demo
  accounts it made earlier (they all use the reserved `@demo.gigflow.example` domain) and the leads,
  follow-ups and history those accounts created, then loads a fresh set. Real accounts and leads in the
  same database are left alone. Run it as often as you like; you always end up with exactly one copy.
- **No password in the code.** It prints a random password once at the end of the run. Set
  `DEMO_PASSWORD` (12+ characters) to choose your own. All demo accounts share it.
- **Same safety rules as the full seed.** It refuses `NODE_ENV=production`, and refuses any hosted
  database unless you also set `CONFIRM_SEED_DATABASE=<exact db name>`. For a public demo, point it at
  a **separate database** (for example `…/gigflow_demo`), not the one with real data.
- It adapts to a customised pipeline (it uses your open, won and lost stages) and refuses, writing
  nothing, if the pipeline has no won or lost stage.

### Sample data button (no command line needed)

Set `ENABLE_SAMPLE_DATA=true` on the API and every signed-in user without any leads sees **"Load sample
data"** on the dashboard. One click adds the same 48-lead example pipeline (follow-ups, stage history, scores,
two leads in the trash) to **their own account only**; "Remove sample data" deletes exactly those leads and
whatever hangs off them, and never touches the user's own leads. It is **off by default**, so a deployment
holding real client data never shows it. Sample leads are recognised by a reserved address domain
(`@sample.gigflow.example`) plus their owner. API: `GET/POST/DELETE /api/sample-data` (see the table).
Use it on a demo deployment (a separate service and database), not on the one real data lives in.

## Running tests

```bash
cd backend
npm test                # Jest + Supertest against an in-memory MongoDB
npm run test:coverage   # same, with a coverage report
npm run eval            # AI evals against a model; see "AI evals" (needs EVAL_MONGODB_URI)
```

`mongodb-memory-server` downloads a real MongoDB 7 binary. If your network blocks that,
point the tests at any reachable server with `TEST_MONGODB_URI=mongodb://…/something_test`
(the database name must contain `test` — every collection is emptied after each test).

Tests spin up a real `mongodb-memory-server` instance per run rather than mocking
Mongoose's query builder — `.find().sort().populate()` chains are easy to mock
incorrectly in a way that passes against the mock but not against real MongoDB
semantics. Coverage includes:

- **Auth**: registration, password hashing (verifies it's never stored in
  plaintext), duplicate-email rejection, password complexity, login,
  user-enumeration resistance, and the privilege-escalation regression test for
  the `role` field.
- **RBAC**: a sales rep cannot list, update, or delete another rep's leads; an
  admin can see leads from every rep; unauthenticated requests are rejected.
- **CRUD + filtering**: default status on create, source validation, status
  filtering, case-insensitive search, and pagination metadata correctness.
- **Activity log**: a create writes one entry, a status change writes a
  `from`/`to` entry, and a no-op update writes zero new entries.
- **Bulk import**: valid rows are created, invalid rows are reported with their
  row number and reason, and an empty payload is rejected.
- **Stats**: per-status and per-source aggregates are correctly scoped to the
  requesting user's role.
- **Assignment & permissions**: a rep cannot assign to a colleague or to a user that
  does not exist; assignees see and can work their leads but cannot delete them; the
  full permission matrix is unit-tested.
- **Soft delete**: hidden from lists/stats/exports, history retained, 404 for outsiders,
  restore audited, double-delete and edit-while-trashed rejected.
- **Lead scoring**: every factor and boundary with hand-computed examples, score invariants over 3,000
  generated inputs, API scoping between reps, source statistics, tie-breaking, and the Copilot tools.
- **AI evals**: the harness itself, the database guard, and that each seeded model flaw is detected.
- **Security regressions**: config validation, CORS allow-list, JWT algorithm pinning,
  role re-check, login timing, regex/operator/CSV/email injection, error-message leakage,
  rate limiting, seed guard. Each fix was mutation-checked (see
  [docs/AUDIT.md](docs/AUDIT.md)).

### Browser tests (Playwright)

`e2e/` drives the **real production build of the frontend** and the **real API** in Chromium against a throwaway MongoDB.
Only the AI model is replaced, by a rule-based stand-in, so it needs no API key and no network.

```bash
cd e2e && npm ci && npx playwright install chromium
E2E_MONGODB_URI=mongodb://127.0.0.1:27017/gigflow_e2e npm test      # starts the API and the frontend itself
```

- 67 tests (Chromium): sign-up and sign-in, a clear message when the server cannot be reached, wrong-password handling, role-based screens, create / edit / move (menu and mouse drag) / delete / restore,
  follow-ups and the overdue banner, score breakdown arithmetic, top opportunities, the Copilot (answers, drafts marked NOT SENT,
  approve / reject), isolation between reps, assignment, the board with 121 leads, follow-up buckets, the sample-data button,
  HttpOnly-cookie sessions, security headers and an accessibility check at five screen widths (no sideways scroll, nothing cut off).
- **The API server drops its database at start.** It reads `E2E_MONGODB_URI` only and refuses Atlas, `NODE_ENV=production`, and any database whose name does not contain `e2e` or `test`.
- Every test creates its own users and leads, so tests run in parallel and do not depend on each other.
- Mutation-checked: 9 deliberate breakages (a login redirect, an access rule, unlinked labels, reversed ranking, a layout overflow, a no-op approve button, a task that does not persist, ...) were each caught.
- On a failure Playwright keeps a screenshot and a trace (`npx playwright show-trace <trace.zip>`); in CI they are uploaded as an artifact.
- **Not covered:** browsers other than Chromium, real touch dragging, screen readers, a real model.

CI (`.github/workflows/ci.yml`) runs the backend suite, a TypeScript typecheck, ESLint (frontend),
a production build for both apps, and the browser tests (against a MongoDB 7 service) on every push and pull request to `main`.

## Docker

```bash
cp .env.example .env
# set JWT_SECRET and MONGO_ROOT_PASSWORD in .env  (openssl rand -hex 48)
docker compose up --build
```

Brings up MongoDB (with authentication, **no published port**), the API (reachable only
through nginx at `/api`) and the web app on <http://localhost:8080>. Both images run as
non-root users; the API has a health check. Compose refuses to start if the two secrets
are missing. *Note: the images have not been built in CI yet — see
[docs/AUDIT.md](docs/AUDIT.md#7-not-verified--read-this-before-trusting-the-rest).*

## API reference

Full interactive documentation is served at `/api-docs` (Swagger UI) and the raw
OpenAPI spec at `/api-docs.json`. A ready-to-import
[Postman collection](docs/GigFlow.postman_collection.json) is also included — its
login request auto-saves the returned JWT into a collection variable so every
other request just works.

### Auth

| Method | Endpoint | Auth | Notes |
|---|---|---|---|
| POST | `/api/auth/register` | — | Always creates a `sales` account. Password 8–72 characters with a letter and a number; a 400 lists each failing field, a duplicate email is a 409 |
| POST | `/api/auth/login` | — | Rate-limited: 20 attempts / 15 min (`RATE_LIMIT_*` env) |
| POST | `/api/auth/logout` | — | Clears the session cookie (cookie mode) |
| GET | `/api/auth/me` | ✅ | Current user |

### Leads

| Method | Endpoint | Auth | Role | Notes |
|---|---|---|---|---|
| GET | `/api/sample-data` | ✅ | any | `{ enabled, loaded }`: is the feature on, and how many sample leads do I have |
| POST | `/api/sample-data` | ✅ | any | Load the example pipeline into my account (409 if already loaded, 404 if the feature is off). Limited to 10 per hour |
| DELETE | `/api/sample-data` | ✅ | any | Remove my sample data and only that |
| GET | `/api/users` | ✅ | any | People you may assign leads to (`_id`, `name`, `email`, `role`; never a hash). Admin → everyone; sales → only yourself |
| GET | `/api/leads` | ✅ | any | Visible leads. `page`, `limit` (≤100), `status`, `source`, `search` (≤100), `sort` — invalid values are a 400 |
| POST | `/api/leads` | ✅ | any | `assignedTo`: admin → any user; sales → self only |
| GET | `/api/leads/:id` | ✅ | creator / assignee / admin | |
| PUT | `/api/leads/:id` | ✅ | creator / assignee / admin | Whitelisted fields; diffs changes → activity + email. 409 if trashed |
| DELETE | `/api/leads/:id` | ✅ | creator / admin | **Soft delete** (to trash); history kept |
| POST | `/api/leads/:id/restore` | ✅ | creator / admin | Restore from trash; 409 if not trashed |
| GET | `/api/leads/trash` | ✅ | any | Trashed leads you may restore (admin: all) |
| GET | `/api/leads/:id/activity` | ✅ | creator / assignee / admin | Audit trail, newest first (also for trashed leads) |
| POST | `/api/leads/bulk-import` | ✅ | any | Max 500 rows; rate-limited: 10/hour |
| GET | `/api/leads/stats` | ✅ | any | Scoped to the caller's visible leads |
| GET | `/api/leads/export/csv` | ✅ | any | Respects active filters; max 5,000 rows |

### Stages

| Method | Endpoint | Role | Notes |
|---|---|---|---|
| GET | `/api/stages` | any | Ordered. Creates the defaults on first use |
| POST | `/api/stages` | admin | `label`, `color`, `kind`; max 12; unique names |
| PUT | `/api/stages/order` | admin | `{ keys: [...] }` — must list every stage once |
| PUT | `/api/stages/:id` | admin | label / color / kind; key immutable; keeps ≥ 1 open stage |
| DELETE | `/api/stages/:id` | admin | 409 while any lead (even trashed) uses it |

### Follow-up tasks

| Method | Endpoint | Role | Notes |
|---|---|---|---|
| GET | `/api/leads/:id/tasks` | can view the lead | 404 if the lead is not visible |
| POST | `/api/leads/:id/tasks` | can edit the lead | 409 if the lead is trashed |
| GET | `/api/tasks` | any | `state` = open/overdue/today/done/all; `today` needs `dayStart`+`dayEnd`; `scope=all` admin only |
| GET | `/api/tasks/summary` | any | `{ open, overdue, dueToday }` for the sidebar badge |
| PUT / DELETE | `/api/tasks/:id` | creator / assignee (lead editor) / admin | |
| POST | `/api/tasks/:id/complete`, `/reopen` | same | Audited |

### AI Copilot

| Method | Endpoint | Role | Notes |
|---|---|---|---|
| GET | `/api/ai/status` | any | `enabled`, model, your daily token budget and usage |
| POST | `/api/ai/chat` | any | `{ message, history }` (plain-text history). Rate-limited per user; 503 if not configured; 429 over budget |
| GET | `/api/ai/actions/pending` | any | Your own unexpired proposals |
| POST | `/api/ai/actions/:id/approve` | the user it was proposed to | Re-checks permissions, creates the follow-up as you. 404 for anyone else, 409 if decided, 410 if expired |
| POST | `/api/ai/actions/:id/reject` | same | |

### Analytics

| Method | Endpoint | Role | Notes |
|---|---|---|---|
| GET | `/api/leads/:id/score` | any (lead you can see) | Score, band, every factor with points and reason, next action. 404 for a lead in the trash |
| GET | `/api/analytics/priorities?limit=5` | any | Top open leads by score (`limit` 1–20), scoped to leads you can see |
| GET | `/api/analytics/overview` | any | Funnel, conversion, by-source, ageing — scoped to visible leads |
| GET | `/api/analytics/team` | admin | Per-person leads/won/lost/win rate/overdue |

The same endpoints are documented interactively at `/api-docs`; a test fails if the docs
and the mounted routes disagree.

## Database schema

```
User
├─ name, email (unique), password (bcrypt, select:false)
└─ role: 'admin' | 'sales'

Lead
├─ name, email, source: Website|Instagram|Referral
├─ status   (a Stage.key; defaults to the first open stage)
├─ stageEnteredAt  (restarts only when status changes; drives ageing)
├─ notes (optional, max 500 chars)
├─ createdBy → User   (owner)
├─ assignedTo → User  (optional; grants view/edit; drives email notifications)
├─ deletedAt, deletedBy  (soft delete; null = live)
└─ indexes: (createdBy, deletedAt, createdAt↓), (assignedTo, deletedAt, createdAt↓),
            (deletedAt, createdAt↓)

Activity
├─ lead → Lead, actor → User
├─ action: created|status_changed|assigned|updated|deleted|restored|note_added|task_added|task_completed
├─ field, fromValue, toValue   (present on diff-based entries)
├─ message   (human-readable, e.g. 'Status changed from "New" to "Contacted"')
└─ index: (lead, createdAt) — timeline queries are O(log n)

Stage
├─ key (unique, immutable), label (≤ 30), order, color (palette enum)
└─ kind: open | won | lost

Task   (follow-up)
├─ lead → Lead, title (≤ 200), notes (≤ 500), dueAt
├─ assignedTo → User, createdBy → User
├─ completedAt, completedBy
├─ sourceAction → PendingAction  (set when an AI proposal created it; unique, so one approval = one task)
└─ indexes: (assignedTo, completedAt, dueAt), (lead, dueAt), (sourceAction, unique sparse)

PendingAction   (an AI proposal waiting for a human)
├─ user → User, tool, input (validated), summary (written by the server, not the model)
├─ status: pending | approved | rejected | failed, expiresAt (30 min), resultId
└─ index: (user, status, createdAt)

AiUsage   (one row per Copilot request; no prompt or lead text is stored)
└─ user, llmModel, inputTokens, outputTokens, steps, tools[], costUsd?, durationMs, outcome
```

## Security notes

The full audit, with a regression test named for every fix, is in
[docs/AUDIT.md](docs/AUDIT.md). In short:

- **Fail-fast configuration.** No insecure defaults: weak/placeholder `JWT_SECRET`,
  wildcard CORS and missing DB config stop the server from booting.
- **CORS is an exact-origin allow-list** (`CLIENT_URL`, comma-separated), never `*`.
- **No client-controlled roles**, and the role is **re-read from the database on every
  request** (a demoted/deleted user loses access immediately).
- **Ownership and assignment are enforced server-side** by one policy module.
- **Injection hardening:** search text is escaped; query strings are schema-validated
  (`?status[$ne]=x` → 400); Mongoose `sanitizeFilter` is on; CSV cells are
  formula-neutralised; email HTML/subjects are escaped/sanitised.
- **Errors don't leak:** unexpected failures return a generic 500; details go to the
  server log only.
- **Rate limiting is tiered and proxy-aware:** auth 20/15 min, bulk import 10/hour,
  everything else 300/15 min; `TRUST_PROXY` makes the limiter see real client IPs behind
  Render/nginx.
- **The AI Copilot is permission-scoped and cannot act on its own** — see
  [AI Copilot](#ai-copilot) for the full model and what it does *not* guarantee.
- **Demo seeding is CLI-only and guarded** — there is no database-wiping HTTP route.
- **Browser hardening:** the Vercel site sends a Content-Security-Policy (no inline or
  third-party scripts), `X-Frame-Options: DENY` and related headers; the browser tests
  check they are enforced. See [docs/SECURITY.md](docs/SECURITY.md).
- **Accessibility:** scanned with axe-core on 11 screens at five widths in both themes (0 violations after fixes) and guarded by browser tests; see [docs/ACCESSIBILITY.md](docs/ACCESSIBILITY.md) for what was and was not checked.
- **Sessions:** by default the JWT is kept in `localStorage` (no XSS sink exists today and the CSP
  blocks injected scripts). An **HttpOnly-cookie mode** with CSRF protection is built and tested;
  it is switched on with `VITE_AUTH_MODE=cookie` plus a same-site `/api` rewrite, and is **not
  enabled on the live site yet**. Steps and risks: [docs/SECURITY.md](docs/SECURITY.md).

## Deployment

| Service | Platform | Notes |
|---|---|---|
| Frontend | [Vercel](https://vercel.com) | `frontend/` as root, `VITE_API_URL` pointed at the Render backend |
| Backend | [Render](https://render.com) | `backend/` as root, build `npm install && npm run build`, start `node dist/server.js`. **Required env:** `MONGODB_URI`, `JWT_SECRET` (≥ 32 chars), `CLIENT_URL` (exact Vercel origin), `TRUST_PROXY=1` — the API will not start without valid values |
| Database | [MongoDB Atlas](https://mongodb.com/cloud/atlas) | Free M0 tier, Mumbai region |

Settings, a read-only post-deploy check (`scripts/smoke.sh`) and a troubleshooting table are in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

`render.yaml` and `docker-compose.yml` are both included if you'd rather deploy via
Render's infra-as-code or a single-VM Docker setup.

## License

MIT — see [LICENSE](LICENSE).

---

<div align="center">

Built by <a href="https://github.com/agniva1803">Agniva Mukherjee</a> ·
<a href="https://www.linkedin.com/in/agniva-mukherjee-b2647b21a">LinkedIn</a>

</div>
