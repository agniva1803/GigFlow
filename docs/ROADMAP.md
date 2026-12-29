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
| M3 | AI Copilot (Anthropic TS SDK, server-side key): 7 tools, permission-scoped, approval for writes, prompt-injection defence, bounded loop, timeouts, token/cost logging | Not started |
| M4 | Deterministic, explainable lead scoring + insights; AI evals | Not started |
| M5 | Playwright, tracing (Langfuse only if justified), docs, deployment | Not started |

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

## Open questions (they change what gets built)

1. **JWT storage** — move to an HttpOnly cookie via a same-origin Vercel `/api` rewrite? (Recommended; changes auth + deployment.)
2. **Anthropic API key and budget** for M3. Until then everything is built and tested against a mocked client.
3. **Registration** — keep it open (anyone becomes a `sales` user) or switch to invite-only? Matters for a client-facing deployment.
