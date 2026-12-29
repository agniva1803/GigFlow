# Deploying GigFlow

Frontend on Vercel, API on Render, database on MongoDB Atlas. This page says what to set, how to check it, and what to do when it fails.
Nothing here has been verified against your live deployment from the build environment; the checks below are how you verify it yourself.

## 1. Settings that must be right

### Render (API, `backend/`)

| Variable | Value | If wrong |
|---|---|---|
| `NODE_ENV` | `production` | Set by `render.yaml` |
| `MONGODB_URI` | Atlas connection string with the **rotated** password | The API exits at boot (by design) and Render restarts it in a loop |
| `JWT_SECRET` | New random value of at least 32 characters (`openssl rand -hex 48`) | The API refuses to start. Rotating it signs everyone out |
| `CLIENT_URL` | Exactly the Vercel origin, e.g. `https://gig-flow-nu-one.vercel.app`: no path, no trailing slash, never `*` | Browsers see CORS errors and the app shows "Network Error" |
| `TRUST_PROXY` | `1` | Rate limits see Render's proxy as one client |
| `ANTHROPIC_API_KEY` | Optional. Add it by hand in the dashboard, never in the repo | Without it the Copilot uses the built-in rule-based assistant (no outside AI). Everything else works |
| `AI_BUILTIN` | Optional. Leave unset (on). `false` switches the Copilot off when there is no key | |

Build `npm install && npm run build`, start `npm start`. `@types/*` packages are in `dependencies` on purpose: Render skips devDependencies and `tsc` needs them.

### Vercel (frontend, `frontend/`)

| Setting | Value |
|---|---|
| Root directory | `frontend` |
| `VITE_API_URL` | `https://<your-render-service>.onrender.com/api` (set it **before** building: Vite bakes it into the bundle) |
| SPA rewrite | `frontend/vercel.json` already rewrites deep links to `index.html` |
| `VITE_AUTH_MODE` | Optional. Leave unset (token mode). `cookie` turns on HttpOnly-cookie sessions; it also needs `VITE_API_URL=/api`, a Vercel rewrite to Render, and `TRUST_PROXY=2` on Render. Steps and risks: [SECURITY.md](SECURITY.md) |

### Atlas

- Network access: Render's outbound IPs change, so Atlas needs `0.0.0.0/0` on the free tier. The password is then the only barrier, so use a long one.
- Use a database user that can read and write only the GigFlow database, not an Atlas admin.
- **Never run the E2E suite, the evals or the seed script against this database.** The E2E suite and the evals refuse an Atlas URI outright. The seed scripts refuse it unless you type the database name to confirm, so don't.
- **Easiest demo: the Sample data button.** On the demo service only, set `ENABLE_SAMPLE_DATA=true` on Render. Anyone who signs up then sees a "Load sample data" button on the dashboard (and "Remove" afterwards). It needs no command line and no shared password. Leave it unset on any service that holds real data.
- **A public demo gets its own database.** Create a second database name on the same cluster (for example `gigflow_demo`), point a second Render service at it, and load it with `npm run seed:demo` using that URI plus `CONFIRM_SEED_DATABASE=gigflow_demo` (run from your own computer, never from Render). Share the printed password only with the people you want in. Re-running the command resets the demo; it never touches other databases.

## 2. Check a deployment

```bash
scripts/smoke.sh https://<api>.onrender.com https://<app>.vercel.app
```

It is read-only (it creates and changes nothing) and checks: `/health`; protected routes answer 401; a wrong login answers 401; no seed route exists;
CORS allows your Vercel origin and no other; `nosniff` is set and `x-powered-by` is not; the API docs load; the web app and a deep link load.
The first request can take about a minute while a free Render instance wakes up; the script waits for it.

Passing means those facts are true. It does **not** prove that sign-in, creating a lead or the board work. After every deploy, do this once by hand:
register, create a lead, drag it to another column, add a follow-up, open the lead page and read its score.

## 3. When something fails

| Symptom | Likely cause | Look at |
|---|---|---|
| API deploy fails during build with TypeScript errors about missing types | A `@types/*` package moved to devDependencies | `backend/package.json` |
| API restarts in a loop | Bad `MONGODB_URI` (password, IP allow-list) or an unsafe config the API refuses | Render logs: the first line says which value was rejected |
| "Network Error" in the browser | `CLIENT_URL` does not exactly equal the page's origin, or `VITE_API_URL` is wrong | Browser console and `smoke.sh` CORS lines |
| Everyone gets 401 right after a deploy | `JWT_SECRET` changed | Sign in again |
| 429 "too many requests" for a whole office | `TRUST_PROXY` not set, so everyone shares one IP | `TRUST_PROXY=1` |
| Copilot says it is switched off | `AI_BUILTIN=false` and no `ANTHROPIC_API_KEY` | Remove `AI_BUILTIN` (or set it to `true`) |
| Sign-in or register says "Can't reach the server" | The browser got no answer: the API is asleep (free tier, up to a minute), the API address in `VITE_API_URL` is wrong, or `CLIENT_URL` does not match the page's address so the browser blocked the call | Open `<api>/health`; compare `VITE_API_URL` (rebuild Vercel after changing it) and `CLIENT_URL`. Open the site by its main address, never a one-off deployment address |
| Copilot returns 429 | Per-user token budget or rate limit (default 200,000 tokens per 24 h) | `AI_DAILY_TOKEN_LIMIT`, `AI_RATE_LIMIT_MAX` |

## 4. Observability: what exists and what was decided against

- Each Copilot request writes one `AiUsage` row (tokens, steps, tools, duration, outcome) and one structured `[ai]` log line. **No message or lead text is stored or logged.**
- Render shows the API logs; `/health` is the platform health check.
- **No tracing service (Langfuse, OpenTelemetry) is installed.** See ROADMAP D26 for why, and what would change that decision.

## 5. Before you show it to a client

- Register is **open**: anyone who finds the URL can create a `sales` account. Decide whether that is acceptable for the audience.
- The JWT is kept in `localStorage`, which a successful XSS could read. The mitigations in place are listed in AUDIT.md; an HttpOnly cookie behind a Vercel `/api` rewrite is the stronger design and is still an open question in the ROADMAP.
- The Copilot has not been run against the real Anthropic API. Run the evals (`npm run eval`, see the README) with your key before relying on it.
