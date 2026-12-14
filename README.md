# School Management System

Node.js + Express + PostgreSQL school management platform with role-specific dashboards for Admin, Teacher, and Parent.

## Current Capabilities

- Role authorization on protected Admin, Teacher, Parent, and Assistant API routes.
- Admin-managed account approval workflow (teacher/parent registration requests).
- Parent child-link request workflow with admin approval.
- Grade change approval flow: teacher submits, admin approves/rejects, parent sees only approved data.
- Teacher-parent private messaging scoped to assigned class relationships.
- Full admin operations for students, teachers, parents, classes, subjects, enrollments, fees, assignments, and audit visibility.
- Android Chrome PWA installation and iPhone Safari Add to Home Screen support.
- Optional one-way Telegram alerts for linked parents and teachers, excluding grades and financial events.

See full role-by-role feature detail in [ROLES_AND_FEATURES.md](ROLES_AND_FEATURES.md).

## Project Structure

```text
backend/
	config/db.js
	controllers/
	middleware/
	routes/
	server.js
frontend/
	login.html
	manifest.json
	service-worker.js
	pwa.js
	admin/index.html
	teacher/index.html
	parent/index.html
	styles/main.css
database/
	init.sql
	migrations/
	seed.js
tests/
	quick-test.js
	system-scan.js
README.md
ROLES_AND_FEATURES.md
```

## Local Setup

1. Install dependencies.

```bash
npm install
```

2. Configure environment variables in `.env`.

```env
PORT=3000
JWT_SECRET=replace-with-a-long-random-secret

DB_HOST=localhost
DB_PORT=5432
DB_USER=postgres
DB_PASSWORD=postgres
DB_NAME=school_management

SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your-email@gmail.com
SMTP_PASS=your-app-password
MAIL_FROM=your-email@gmail.com
ADMIN_CONTACT_EMAIL=admin@school.com
```

3. Initialize/seed database.

```bash
npm run seed
```

`npm run seed` clears existing School-OS data before seeding. Use it only with a disposable database; never run it against the shared or production database.

For an account-only reset that preserves school records, preview first and require the explicit confirmation flag:

```bash
npm run reset:accounts -- --dry-run
npm run reset:accounts -- --confirm-all-account-reset
```

The account reset removes old login roles and registrations, clears Telegram account links and AI usage, preserves academic/operational records, and creates fresh `admin`, `teacher1`, and `parent1` test logins. It reuses existing active teacher/parent profiles and saves the generated passwords to an ignored local file in `database/`. Do not run it unless the account reset is intended.

4. Start server.

```bash
npm start
```

5. Open [http://localhost:3000/login](http://localhost:3000/login).

The current client gate serves the app to Android Chrome and iPhone/iPad browsers (as well as the configured official mobile-app User-Agent). Desktop browser access is restricted; this is a compatibility gate, not authentication.

## Login and Registration Behavior

- Admin login requires username + password.
- Admin, teacher, parent, and student login require a password; email is retained on teacher/parent profiles for school record linking and is not a sign-in factor.
- Teacher/parent registration is strict: required fields must exactly match admin-maintained records. New accounts require a password of at least 12 characters, stored as a bcrypt hash.
- A parent adding another child to an existing account must enter that account's current password.
- New teacher/parent registrations are pending until admin approval.

## PWA Installation

- On Android, open the deployed HTTPS site in Chrome and use **Install app** when offered, or Chrome's install menu.
- On iPhone/iPad, open the site in Safari and choose **Share -> Add to Home Screen**.
- The service worker does not cache API responses or private page content; the app requires a network connection.

## Telegram Alerts

The bot sends one-way, generic alerts to directly affected parents/teachers with active Telegram links. Examples include attendance and homework updates or a class-targeted broadcast. It does not send grades or financial/fee information, and it does not send every event to every user.

To enable alerts:

1. Apply `database/migrations/20261205_telegram_alerts.sql` to the PostgreSQL database once.
2. Set `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, and `TELEGRAM_WEBHOOK_SECRET` in the backend deployment environment. Never commit or share the bot token.
3. Configure Telegram's webhook to `https://<render-service-host>/telegram/webhook` using the same webhook secret.
4. An admin generates a single-use link for a parent/teacher; the code expires after 7 days. The account holder opens the link in Telegram and taps **Start** to link their chat.

Telegram alert delivery failures are logged and do not change the result of the school-system operation. No SQL changes are needed for PWA installation or HTTP security headers.

## Class Teachers and Attendance

Before using daily attendance on an existing database, apply `database/migrations/20261210_class_attendance.sql` once. It creates the class-teacher assignment and attendance-session tables and creates saved session headers for existing attendance without deleting attendance rows.

- Admins assign one main class teacher and an optional assistant per class, academic year, and term under **Class Assignment**. A teacher can be assigned to only one class for that academic-year/term; the class code is shown when assigning.
- Only the assigned main/assistant teachers get the Attendance tab and attendance API access for that class/year/term.
- Teachers can record a class once per weekday, for today or a past weekday, by marking every student **Present** or **Absent** and saving the whole roster. Weekends and future dates are rejected. There is no holiday calendar; the school skips attendance on holidays.
- The first teacher to save owns editing. The other assigned teacher can view the saved session and must explicitly take over before editing. A successful save publishes the session to parents; changing a mark notifies linked Telegram guardians after save.
- Parents can filter their child's saved attendance by academic year and term. Admins can filter saved attendance by class, academic year, term, and date in a read-only view; results stay blank until all filters are applied.

## Testing

Quick suite:

```bash
npm test
```

Full system regression scan:

```bash
node tests/system-scan.js
```

## Key API Groups

- Auth: `/api/auth`
- Admin: `/api/admin`
- Teacher: `/api/teacher`
- Parent: `/api/parent`

## Security Notes

- Protected API route groups require a valid JWT and role authorization; login, health, and Telegram webhook endpoints are intentional exceptions.
- JWTs are signed and verified with HS256. Configure a strong, private `JWT_SECRET` in production.
- The browser/client check is a compatibility gate, not an authentication boundary; User-Agent values can be spoofed.
- The current browser gate allows Android Chrome and iPhone/iPad User-Agents; ordinary desktop browser User-Agents receive the restricted-access page.
- The current baseline response headers include MIME-sniffing and framing protections, a referrer policy, and HSTS on HTTPS requests. This is not a complete Content Security Policy.
- CORS allows same-origin requests by default. Set `CORS_ALLOWED_ORIGINS` to a comma-separated list of exact HTTP(S) origins only when a separate frontend origin is required.
- API requests are limited to 300 per IP per 15 minutes. Login allows up to five failed attempts per IP per 15 minutes; registration allows 10 requests per hour and recovery endpoints allow five requests per 15 minutes. Rate-limit responses use HTTP 429 and `Retry-After`.
- Rate limits use in-memory storage and are per server process. Use a shared rate-limit store before scaling to multiple instances.
- `TRUST_PROXY_HOPS` defaults to `1` for the Render reverse proxy; set it to the actual trusted proxy hop count for other deployments. Do not trust arbitrary forwarded-IP headers.

For detailed technical operations and Render/Supabase deployment instructions, see [DEV_TECHNICAL_GUIDE.md](DEV_TECHNICAL_GUIDE.md).
