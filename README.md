# LendLoop

A neighbourhood tool-lending board: neighbours list tools they are willing to lend, others
request them for a date range, and n8n handles the notifications and the overdue reminders so
nobody has to chase anybody.

Built with **Next.js (App Router) · TypeScript · Convex · Clerk · n8n**.

---

## What it does

**Public (no account)**

- Landing page with the LendLoop tagline.
- Read-only list of available tools - name and category only, never owner details.
- A "Sign in to lend or borrow" button wired to Clerk.

**Signed in**

- **Browse tools** - every listing with availability, filterable by category.
- **Request a tool** for a date range (overlapping requests are rejected server-side).
- **My listings** - create, edit and remove your own tools.
- **My requests** - what you have asked for, with status.
- **Incoming requests** - approve, decline, and mark a loan returned.
- **Admin** (role-gated) - every loan in the system, and a "trusted lender" toggle per tool.

Every automation that fires is shown under the loan it belongs to, e.g.
`Automation · log · 12/29/2026, 3:52 AM: Cordless drill was due back on 2026-12-27. Reminder sent to Sam.`

## Roles and access control

Roles live in the `users` table and are resolved server-side:

- A new sign-in gets `user`.
- An email listed in the Convex env var `ADMIN_EMAILS` (comma separated) gets `admin`.

Every Convex function re-checks the caller through `ctx.auth.getUserIdentity()` and then the
database row - the UI never decides anything:

| Action | Who |
| --- | --- |
| List / edit / remove a tool | its owner (admin may override) |
| Request a tool | any signed-in member who does not own it |
| Approve / decline | the tool's owner only |
| Mark returned | the tool's owner or the borrower |
| All loans, trusted-lender toggle | admin only |

## Automation (n8n)

Two workflows, both committed as importable JSON in `n8n/`:

### 1. `lendloop-request-notification.json`

`Convex (scheduled action)` -> **POST webhook** -> verify HMAC -> build message -> **POST `/notification`**
back to Convex -> the app displays it on the loan.

Fires when a request is created, approved, declined or returned.

### 2. `lendloop-overdue-reminders.json`

`Schedule (daily 09:00)` -> sign request -> **GET `/overdue`** -> one item per loan -> sign reminder ->
**POST `/reminder-status`**.

`/overdue` returns approved loans whose end date has passed and that have not been reminded yet,
so the workflow cannot nag the same person twice.

### How the two directions are secured

- **Convex -> n8n**: `x-lendloop-timestamp` + `x-lendloop-signature` where the signature is
  `HMAC-SHA256(secret, "${timestamp}.${rawBody}")`. The n8n Code node recomputes it with
  `crypto.timingSafeEqual` and answers **401** for a missing, wrong or stale signature.
- **n8n -> Convex**: the same scheme, with the request path folded in for `GET /overdue`
  (`"${timestamp}.GET./overdue"`) so a signature cannot be replayed against another endpoint.
- **Replay protection**: every timestamp must be within 5 minutes of the server clock.
- **Idempotency**: every event carries a key -
  `"<loanId>:<status>:v<version>"` for request events and `"overdue:<loanId>:<endDate>"` for
  reminders. Convex records the key in `automationEvents` (and `notifications`) before acting, so
  a replayed event returns `{ recorded: false }` and changes nothing.
- **Secrets** live in environment variables only (`N8N_SHARED_SECRET`, `LENDLOOP_SITE_URL`,
  `CLERK_SECRET_KEY`). Nothing is hard-coded, and the exported workflow JSON contains no
  credentials - only `$env` references.

## Data minimisation

- The public list returns **only** `name` and `category`.
- The event Convex sends to n8n carries only the fields a notification needs (no emails, no
  addresses, no free text beyond the tool name and display names).
- The `notifications` table stores the message that was sent and its idempotency key, nothing else.

## Run it locally

### 1. Next.js + Convex

```bash
npm install
npx convex dev          # creates/uses a dev deployment and writes NEXT_PUBLIC_CONVEX_* to .env.local
npm run dev             # http://localhost:3000
```

### 2. Clerk

```bash
npx clerk@latest init   # accountless dev keys, or link an existing app
```

Then set the issuer domain on the Convex deployment:

```bash
npx convex env set CLERK_JWT_ISSUER_DOMAIN https://your-instance.clerk.accounts.dev
```

### 3. Convex environment variables

```bash
npx convex env set N8N_SHARED_SECRET "$(openssl rand -hex 32)"
npx convex env set N8N_WEBHOOK_URL http://localhost:5678/webhook/lendloop-request
npx convex env set ADMIN_EMAILS you@example.com
```

### 4. n8n

```bash
N8N_SHARED_SECRET=... LENDLOOP_SITE_URL=https://your-deployment.convex.site \
  docker compose up -d
```

Open http://localhost:5678, **Import from file** both JSONs from `n8n/`, then **activate** them.
The Code nodes need `NODE_FUNCTION_ALLOW_BUILTIN=crypto` (already set in `docker-compose.yml`).

Without Docker: `npx n8n` with the same two environment variables.

### 5. Smoke-test the signed endpoints

```bash
SITE=https://your-deployment.convex.site
SECRET=$N8N_SHARED_SECRET
TS=$(python3 -c 'import time;print(int(time.time()*1000))')
SIG=$(python3 -c "import hmac,hashlib;print(hmac.new('$SECRET'.encode(), f'$TS.GET./overdue'.encode(), hashlib.sha256).hexdigest())")

curl -s "$SITE/overdue?today=2026-12-29"                                  # 401 missing signature
curl -s -H "x-lendloop-timestamp: $TS" -H "x-lendloop-signature: bad" \
     "$SITE/overdue?today=2026-12-29"                                    # 401 bad signature
curl -s -H "x-lendloop-timestamp: $TS" -H "x-lendloop-signature: $SIG" \
     "$SITE/overdue?today=2026-12-29"                                    # 200 {"count":...}
```

## Tests that were actually run

Everything below was executed against the running stack (Next.js + self-hosted Convex + a local
n8n), not reasoned about.

| Check | Result |
| --- | --- |
| `GET /overdue` with no signature | `401 {"error":"missing signature"}` |
| `GET /overdue` with a wrong signature | `401 {"error":"bad signature"}` |
| `GET /overdue` with a 10-minute-old timestamp | `401 {"error":"stale timestamp"}` |
| `GET /overdue` signed correctly | `200 {"today":...,"count":0,"loans":[]}` |
| n8n webhook with no signature | `401 {"ok":false,"error":"missing signature"}` |
| n8n webhook with a correct signature | `200 {"ok":true}`, body forwarded intact |
| Convex -> n8n -> Convex round trip | notification recorded and shown on the loan: `Automation · log · ... Your request for Cordless drill was approved` |
| `POST /notification` replayed with the same key | `200 {"recorded":false,"reason":"duplicate"}` - one row only |
| `POST /reminder-status` replayed | `200 {"recorded":false,"reason":"already recorded"}` |
| `POST /reminder-status` with a bad signature | `401 {"error":"bad signature"}` |
| Full UI flow in a real browser (Playwright, real Clerk sign-in) | admin lists a tool, borrower requests it, admin approves, borrower sees `approved` + the automation line |
| Public page | lists the tool, does not show the owner's name |

The Playwright script used for the UI flow is `e2e.mjs` (it expects two Clerk test users and the
local stack running).

## What I would change for production

1. **Postgres, not SQLite** for the self-hosted Convex backend, and a hosted Convex deployment
   with backups.
2. **Real delivery channels** in n8n (email/Slack/Discord) with retries and a dead-letter
   workflow; today the notification is recorded in the app and logged, which keeps the demo
   offline-safe.
3. **Key rotation** for `N8N_SHARED_SECRET` (two active secrets, accept both for a window) and
   per-environment secrets in a manager rather than env files.
4. **Rate limiting** on the webhook and the HTTP actions, plus an allowlist of n8n egress IPs.
5. **Audit log** for admin actions (trusted-lender changes, forced removals) - currently only
   automation events are recorded.
6. **Timezone-aware due dates**: dates are stored as `YYYY-MM-DD` strings and compared as such;
   production should store an absolute instant plus the lender's timezone.
7. **Optimistic UI and error toasts** instead of the current inline messages, and a real test
   suite (Vitest for the Convex functions, Playwright for the flows).
