# Developer and Technical Team Guide

## 1. Architecture Overview

This project is a monorepo with:

- Node.js + Express backend in backend
- Static frontend pages in frontend
- PostgreSQL schema and seeds in database
- API/system tests in tests

Core runtime:

- Entry point: backend/server.js
- NPM start command: npm start
- Server default port: 3000

## 2. Backend Technical Notes

### 2.1 Auth model

- Admin login: username + password
- Teacher, parent, and student login: username + password. Email remains on teacher/parent profiles for school-record linking and is not used to sign in.
- Registration requires a password of at least 12 characters. Passwords are stored as bcrypt hashes. An existing parent must use their current password when requesting an additional child link.
- Protected API groups verify HS256 JWTs and then load the current account status and roles from PostgreSQL.
- The login and Telegram webhook endpoints are intentional public entry points. The mobile/browser User-Agent check is a compatibility gate, not authentication.
- The current client gate allows the configured official-app User-Agent, Android Chrome, and iPhone/iPad User-Agents; desktop browser User-Agents are restricted.

### 2.2 Role authorization

Role guards are enforced on route groups:

- /api/admin for admin
- /api/teacher for teacher
- /api/parent for parent

### 2.3 Approval workflows

- Registration requests are queued for admin approve/reject
- Parent child-link requests are admin-approved
- Grade changes are queued for admin approve/reject before parent visibility

### 2.4 Messaging boundaries

- Teacher private messaging is parent-scoped to assigned classes
- Parent can reply in message conversations
- Admin has admin messaging endpoints for private/broadcast workflows

### 2.5 PWA and Telegram alerts

- The PWA manifest is `frontend/manifest.json`; its start URL is `/login`.
- Android users install from Chrome on the HTTPS Render URL. iPhone/iPad users use Safari's **Share -> Add to Home Screen** flow.
- `frontend/service-worker.js` is network-only: it does not cache API responses or private page content, so offline access is not provided.
- `frontend/pwa.js` registers the worker, exposes Chrome's install prompt on the login screen, and shows iOS install instructions.
- Telegram linking and delivery are implemented in `backend/routes/telegram.js`, `backend/controllers/telegramController.js`, and `backend/telegram.js`.
- Link codes are single-use and expire after 7 days. The webhook endpoint must be registered with Telegram as `https://<render-service-host>/telegram/webhook`, using `TELEGRAM_WEBHOOK_SECRET`.
- `database/migrations/20261205_telegram_alerts.sql` creates the three Telegram tables. Apply it manually once to the shared PostgreSQL database; do not rerun it if the tables already exist.
- Alerts are generic and sent only to directly affected, actively linked parents/teachers for supported non-grade, non-financial events. A class broadcast targets parents with students in that active class, not all users. Grades, grade changes, fees, tuition, and other financial data are excluded.
- The bot only sends alerts; messages to the bot receive a prompt to use the school app. Configure `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, and `TELEGRAM_WEBHOOK_SECRET` as private backend environment variables. Never put the bot token in source or logs.
- Telegram send or recipient-lookup failures are logged and do not alter the school operation's response.
- Daily attendance uses `attendance_sessions` for publish/edit ownership and `class_teacher_assignments` for one main plus optional assistant per class/year/term. Existing databases need `database/migrations/20261210_class_attendance.sql` applied once; it backfills session headers while retaining existing attendance rows.
- `POST /api/teacher/attendance/session` saves a complete Present/Absent roster transactionally. Session uniqueness is one class/day; only weekdays up to the database's current date are allowed. The first saver owns editing; the other assigned teacher must call the takeover endpoint before changing a saved session.
- Parent attendance reads only saved sessions and accepts student, academic-year, and term filters. Admin attendance is read-only and requires class, academic year, term, and date filters. Telegram notices are sent after save for changed marks to linked guardian accounts only.

## 3. Data and Environment

Required environment variables:

- PORT
- JWT_SECRET
- DB_HOST
- DB_PORT
- DB_USER
- DB_PASSWORD
- DB_NAME
- TRUST_PROXY_HOPS (defaults to 1 for the Render reverse proxy)
- CORS_ALLOWED_ORIGINS (optional comma-separated exact origins; same-origin requests are allowed by default)

Telegram (when enabling the one-way alert integration):

- TELEGRAM_BOT_TOKEN
- TELEGRAM_BOT_USERNAME
- TELEGRAM_WEBHOOK_SECRET

Email-related (if SMTP features are used):

- SMTP_HOST
- SMTP_PORT
- SMTP_SECURE
- SMTP_USER
- SMTP_PASS
- MAIL_FROM
- ADMIN_CONTACT_EMAIL

Database driver config is in backend/config/db.js and uses the DB_* variables above.

## 4. Local Developer Workflow

### 4.1 Install and run

```bash
npm install
npm run seed
npm start
```

### 4.2 Test commands

Quick tests:

```bash
npm test
```

Full regression scan:

```bash
node tests/system-scan.js
```

Focused authentication and HTTP security tests:

```bash
npm run test:security
```

`npm run seed` and `npm run reset` clear School-OS tables and are only for disposable databases. Never run them against the shared or production database.

For an approved account-only reset that retains school records, run the dry-run and then use the explicit confirmation flag:

```bash
npm run reset:accounts -- --dry-run
npm run reset:accounts -- --confirm-all-account-reset
```

This resets login access, clears registration requests and Telegram link state, disables legacy accounts retained for email-log foreign keys, and seeds fresh admin/teacher/parent test logins linked to existing active profiles. It writes generated test credentials to an ignored local file under `database/`; keep that file private.

## 5. Current Deployment (Render + PostgreSQL)

The Express service serves both the static PWA and API from one origin, so a separate frontend domain is not required. Render's provided HTTPS service hostname is sufficient; purchasing a custom domain is optional. The current server client gate permits Android Chrome and iPhone/iPad browser User-Agents, not ordinary desktop browsers.

1. Connect the GitHub repository to a Render Web Service.
2. Use `npm install` as the build command if required and `npm start` as the start command.
3. Set the required `JWT_SECRET` and `DB_*` values in Render's environment settings. Add SMTP variables only if email features are used.
4. If Telegram alerts are enabled, also set the Telegram variables listed above.
5. Apply the database schema/migrations to the shared PostgreSQL database. The Telegram migration must be applied once if its tables are not already present.
6. Deploy and check `GET /api/health` on the Render hostname.
7. If using Telegram, register its webhook at `https://<render-service-host>/telegram/webhook` with the configured webhook secret.

Do not put secrets in Git, documentation examples containing real credentials, browser code, or logs. Keep the PWA and API on the same origin unless routing/CORS are deliberately reconfigured.

## 6. HTTP and Authentication Security Notes

- `backend/server.js` sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, CSP `frame-ancestors 'none'`, and `Referrer-Policy: strict-origin-when-cross-origin`. HSTS is sent on secure requests.
- The CSP currently contains only the `frame-ancestors` directive; it is not a full resource policy.
- CORS defaults to same-origin only. Configure `CORS_ALLOWED_ORIGINS` with exact HTTP(S) origins only if a separate frontend origin is needed.
- JWT signing and verification are pinned to HS256. Protected routes re-check the account's approved status and role membership in the database.
- All supported login roles require a password; parent/teacher email is retained for profile linking and is not accepted as a sign-in factor. New registrations require 12+ character passwords, which are bcrypt-hashed.
- The Android Chrome and iOS User-Agent checks only govern browser access compatibility; they are not a security boundary because User-Agent headers can be imitated.
- API requests are limited to 300 per IP per 15 minutes, login to five failed attempts per IP per 15 minutes, registration to 10 attempts per hour, and recovery routes to five attempts per 15 minutes. Responses include standard rate-limit headers and HTTP 429 with `Retry-After`.
- Rate limiting uses an in-memory store per Node process. Configure a shared store before running multiple service instances.
- `TRUST_PROXY_HOPS` defaults to one hop for Render. Forwarded-IP headers are only trusted through the configured proxy count.

## 7. Operational Checklist

Before go-live:

- Rotate default credentials from seed data.
- Set strong JWT_SECRET.
- Configure SMTP for production sender.
- Verify the actual CORS configuration before deploying a separate frontend origin.
- Never share parent/teacher login credentials; their sign-in requires a password, while email is used for profile linking.
- Confirm HTTPS on the Render hostname and rotate secrets if they are exposed.
- Run node tests/system-scan.js against deployed environment where possible.
- Confirm backup/restore plan for Supabase database.
