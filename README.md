# EchoMind

A mobile-first personal assistant for the UK market — built around
**deterministic engines that do verifiable work**, not a chatbot wrapper.

EchoMind keeps a durable memory of the signed-in user, watches their inbox
and calendar, detects deadlines, rights, renewals and refunds, follows up
on promises, and verifies outcomes — with evidence attached. It answers in
English first; Persian is supported for input and replies.

> **Status: active development, not a finished product.** This repository is
> published as open source so anyone can read, run and improve it. Do not
> treat it as production-ready, and do not assume a feature works on a phone
> until it has been tested on a physical device. Anything labelled
> *example* or *sample* in the app or the website is demo content, not real
> data.

## What it is — and what it is not

- **It is** a personal mobile assistant: memory, obligations, promises,
  watches, cases, documents and conversation history for one signed-in
  user, with actions that are planned, confirmed, executed and verified.
- **It is not** a chatbot wrapper. Open-ended chat is the smallest part of
  the product; the core is the engines below.
- **It is not** a replacement for your email, bank or calendar apps. It
  works *through* those connections, with your explicit authority, and
  every consequential action needs confirmation.

## The six differentiators

1. **Personal Life Graph** — one user-owned graph across memory, cases,
   obligations, promises and evidence.
2. **Obligation Engine** — detects deadlines, rights, renewals, refunds
   and commitments before the user remembers them.
3. **Promise Tracker** — records what people and companies promised,
   attaches evidence, and follows up.
4. **Outcome Loop** — plan → confirm → act → verify → follow up, rather
   than answer-only chat.
5. **Bounded Authority** — every external action has an explicit authority
   envelope, an evidence trail, and an audit record. High-impact actions
   need confirmation, are idempotent, and fail closed.
6. **UK-first outcome engines** — consumer rights, Delay Repay, travel and
   financial-friction workflows grounded in UK context.

## The ten deterministic engines

All ten run as rule-based engines — no model call is needed for them.
Each has a backend service, an API endpoint and a doc under `docs/`.

| # | Engine | What it does | Doc |
|---|--------|--------------|-----|
| 1 | **Inbox Watch** | Scans Gmail for deadlines, rights, renewals and refunds; proposals go through propose → confirm → audit into the Life Graph | `docs/inbox-watch.md` |
| 2 | **Promise Chaser** | Follow-up cadence (check −3d, verify on the day, chase +7d, escalate +14d) and draft chase emails, sent only through Bounded Authority | `docs/promise-chaser.md` |
| 3 | **Outcome Verifier** | Verifies an obligation or promise against Gmail (verified / awaiting / failed), persisted in the Life Graph | `docs/outcome-verifier.md` |
| 4 | **Delay Repay Claim Pack** | Estimate, draft, filing deadline (journey + 28 days), operator claim page, evidence checklist and filing obligation | `docs/claim-pack.md` |
| 5 | **Consumer Rights Case File** | Pathway, notice and 30-day / 6-month deadlines, stored as a Life Graph case node with guarding obligations | `docs/case-file.md` |
| 6 | **Renewal Guard** | Decision deadline (renewal − 7 days), annual cost parsed from £ amounts, keep / cancel / switch, plus a calendar blocker | `docs/renewal-guard.md` |
| 7 | **Travel Guard** | Calendar trips × Gmail bookings: confirmed / missing booking / disruption | `docs/travel-guard.md` |
| 8 | **Morning Brief** | Deterministic daily digest, ranked by urgency, in English and Persian | `docs/morning-brief.md` |
| 9 | **Evidence Locker** | Completeness scoring and an exportable JSON evidence pack for court, ombudsman or FOS | `docs/evidence-locker.md` |
| 10 | **Calendar Guard** | Overlap and travel-risk detection on the upcoming calendar | `docs/calendar-guard.md` |

Supporting systems: `docs/connections-hub.md` (connection statuses),
`docs/project-delegation.md` (per-project task delegation),
`docs/mentor-plugin.md` (generic pluggable agent hub),
`docs/persian.md` (Persian intent layer), `docs/voice-stt.md` (voice).

## How it answers

- **Structured requests** (inbox, promises, renewals, claims, briefs, …)
  are answered by the deterministic engines above.
- **Open, free-form questions** need a language model. A model key is
  **optional and server-side only** (`GEMINI_API_KEY` on the backend).
  Without one, the app answers from its built-in deterministic engines
  and **says so honestly** instead of staying silent or inventing an
  answer. There is no key for the end user to obtain, and no key is ever
  baked into the app or the APK.
- **Voice:** on-device speech recognition on the phone where available;
  a server transcription endpoint (`POST /api/v1/voice/transcribe`) exists
  as a fallback and needs the server-side model key. Voice commands can
  also open apps on the phone (Instagram, YouTube, Gmail, Drive, Docs,
  Sheets, Calendar) — see `docs/echomind-open-app-round8.md`.
- **Notifications:** a delegated task that finishes reports that it is
  done; one that fails reports the reason. The in-app task list shows the
  result and the reason.

## Architecture

```
echomind/
├── backend/    FastAPI (Python) — API, engines, connectors, voice
├── frontend/   Next.js 14 App Router PWA + Capacitor 7 Android wrapper
├── docs/       One doc per engine/feature, plus round-by-round build notes
├── AGENTS.md, MASTER_BOOK.md, ECHOMIND_MASTER_SPEC.md
├── ANDROID.md, DEPLOY.md
└── docker-compose.yml, railway.toml, render.yaml
```

- **Backend:** FastAPI, `/api/v1` (125+ routes: chat, life graph,
  promises, obligations, outcomes, watches, travel, voice, providers,
  and the Google / bank / Instagram / YouTube connectors). Health:
  `GET /api/v1/health`; readiness: `GET /api/v1/ready`.
- **Frontend:** Next.js 14 + React 18 + Tailwind, exported as a static
  PWA and wrapped with Capacitor (`com.echomind.assistant`,
  “EchoMind Assistant”). The product website lives at the `/site` route
  in the same frontend. Sign-in is via Clerk (`@clerk/react`).
- **Rules for contributors:** read `AGENTS.md` first, then
  `MASTER_BOOK.md`, `ECHOMIND_MASTER_SPEC.md`, `ANDROID.md`, `DEPLOY.md`.
  Additive changes over rewrites; security boundaries server-side;
  secrets never in the client; every record owner-scoped; fail closed.
  No phase is complete without executable verification.

## Quick start

### Backend

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r backend/requirements.txt   # or per backend/README if present
uvicorn app.main:app --reload --port 8000 # from backend/
# or: docker compose up --build        (from the repo root)
```

Check `GET http://localhost:8000/api/v1/health` → `{"status":"healthy"}`.

Tests:

```bash
python -m pytest backend/tests -q
```

### Frontend (web)

```bash
cd frontend
npm ci
npm run dev        # http://localhost:3000
npm run typecheck
npm run build
```

Set `NEXT_PUBLIC_API_URL=http://localhost:8000/api/v1` before building
(see `frontend/.env.*.example` files).

### Android

```bash
cd frontend
npm run export:android   # static export, bakes in NEXT_PUBLIC_API_URL
npm run android:sync     # copy web assets into the Capacitor project
npm run android:open     # open in Android Studio
```

`NEXT_PUBLIC_*` values are compiled into the bundle — changing the API
URL or the Clerk key later requires a new export. Physical devices need
a hosted HTTPS API; `127.0.0.1` inside the APK is the phone, not your PC.
See `ANDROID.md`.

## Configuration

### Frontend (build-time, `NEXT_PUBLIC_*`)

| Variable | Required | Notes |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | Yes | e.g. `https://<your-api-host>/api/v1` |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | For sign-in | Clerk **publishable** key only (`pk_test_…` / `pk_live_…`). Without it the app shows an “Auth setup” state and cannot sign in. The Clerk **secret** key is never used by the client. |

### Backend (server-side only — never in the client)

| Variable | Required | Notes |
|---|---|---|
| `ENVIRONMENT` | Yes | `development` / `production` |
| `CORS_ORIGINS` | Yes | Comma-separated origins; wildcard `*` is rejected in production |
| `GEMINI_API_KEY` | Optional | Server-side model key for open chat and server transcription. Leave empty to stay fail-closed — the deterministic engines keep working. |
| `GEMINI_MODEL` | Optional | Default `gemini-2.0-flash` |
| `CLERK_ISSUER`, `CLERK_JWKS_URL` | For sign-in | Token verification on the backend |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | For Google connectors | Gmail, Calendar, Drive, Docs, Sheets via OAuth |
| `CONNECTOR_TOKEN_KEY` | For connectors | Encrypts stored connector tokens |

Copy `.env.example` to `.env` and fill in your own values. **Never commit
a real `.env`.**

## Deploy

See `DEPLOY.md` for the full guide. In short:

- **Backend** on Railway or Render (root `backend`, binds `0.0.0.0:$PORT`).
- **Frontend** on Vercel (root `frontend`, `npm ci`, `npm run build`),
  with `NEXT_PUBLIC_API_URL` set before the first production build.
- **Android** via CI (`android-apk` workflow, manual dispatch) or
  `npm run export:android` locally.

## Connectors — what needs an account or a key

| Connector | Needs | Status |
|---|---|---|
| Gmail + Calendar | Google OAuth grant | Built |
| Drive / Docs / Sheets | Google OAuth grant | Built |
| Bank (read-only) | TrueLayer account | Built, read-only; no payment route |
| Instagram | Instagram Login | Built, read-only |
| YouTube | Google OAuth (`youtube.readonly`) | Built, read-only |
| MENTOR / plugin hub | A plugin endpoint + session | Generic hub; a plugin is configured per deployment, not bundled |
| Push notifications | Firebase project (FCM) | Not built — local notifications only |

Each connector must be set up by the person deploying the app; none of
them works without the corresponding account, OAuth grant or key. The
Connections Hub in the app reports each connector's real status instead
of pretending it is connected.

## Honest limits

- **No live flight search or booking.** Travel quotes are illustrative
  estimates only — prices and hotel names are examples, not live prices
  or availability — and nothing is booked by the app. Travel Guard
  cross-checks trips against bookings already in Gmail; there is no
  flight-price provider.
- **No true push for a fully closed app.** That needs FCM, which is not
  built.
- **No Play Billing.** Subscriptions / trials are not wired up.
- **Sign-in needs a Clerk application.** The app ships with no account
  system of its own.
- **Sample data is sample data.** Any example jobs, claims or ledger
  entries in the website or demo screens are labelled as examples.
- **Phone testing is the gate.** Headless and unit checks verify logic
  only; a feature is not “working” until it has been tested on a real
  Android device.

## License

MIT License — see [LICENSE](LICENSE).

## Further reading

- `AGENTS.md` — agent and contributor rules (read first)
- `MASTER_BOOK.md` — the product book
- `ECHOMIND_MASTER_SPEC.md` — the full master specification
- `docs/world-best-ten.md` — the ten engines and their verification
- `docs/top3-comparison.md` — an honest comparison with the top three
  assistants (what EchoMind does and does not have)
- `docs/website.md` — the product website
