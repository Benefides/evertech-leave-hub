# Evertech Leave Hub

A leave tracker for Evertech, built on the same stack as the timesheet app: **React + TypeScript (Vite)**, **Node.js + Express + TypeScript**, **Prisma + PostgreSQL**, and **Microsoft Entra ID (Microsoft 365) sign-in**.

It runs on its own and does not sync with Odoo.

## What it does

**Leave & benefits page** (same layout as the reference screen)
- Cards for total, pending, approved, rejected and cancelled requests, plus who is on leave today. Click a card to filter.
- A "waiting for you" banner and a bell count for approvers.
- **Leave requests** tab: search by name, employee number or request number; filter by leave type and dates; switch between My requests, My team, Everyone and Waiting for me; **Export CSV** (opens in Excel).
- **Balances** tab: your own balance cards, plus a table for your team or the whole company as on any date, with CSV export.
- **Calendar** tab: who is off each day, with approved and pending leave shown differently, holidays and weekends shaded, and a department filter. Other people's leave types are shown only to their HOD and HR; everyone else sees "On leave".
- **Holidays** tab: UAE public holidays. HR adds them, and marks Islamic holidays as expected until the moon sighting confirms them.

**Applying**
- Live summary while you fill in the form: working days (weekends and public holidays skipped), full-pay, half-pay and unpaid (LOP) split, balance on the leave date, warnings, and who approves first.
- Half days, reason, contact while away, handover, and document uploads (PDF, Word, images).
- HR can apply on someone's behalf.

**Approvals**
- **HOD → HR → HR Manager → GM**, configurable in Settings. A stage is skipped when nobody other than the applicant can approve it (for example, when the HR executive applies, the HR stage is skipped).
- Nobody approves their own leave. If two approvers click at the same moment, only the first click counts.
- Approvers see a balance check (like the "To be filled by HR" box on the paper form). HR can change the pay split.
- A reason is required to reject. Employees can cancel pending leave, or approved leave that hasn't started yet. HR can cancel any leave. Cancelled days go back to the balance.
- Full history on every request, and an email at each step.

**Leave rules (UAE Labour Law defaults, all editable)**

| Type | Days | Pay | Notes |
|---|---|---|---|
| Annual | 30/year, earned 2.5/month | Full | Unpaid during probation; shortfall becomes LOP |
| Sick | 90/year | 15 full, 30 half, 45 unpaid | Unpaid during probation; certificate required |
| Maternity | 60 calendar days | 45 full, 15 half | Female employees only |
| Parental | 5 working days | Full | |
| Bereavement | 5 days | Full | HR adjusts for 3-day cases |
| Study | 10/year | Full | After 24 months of service |
| Hajj | 30 calendar days | Unpaid | Once per employment |
| Compassionate | No cap set | Full | Evertech to confirm |
| Unpaid | No cap | Unpaid | |

- Probation is 6 months, and can be set per employee.
- The weekend is Sat/Sun, and the leave year runs Jan–Dec.
- **Carry-forward is automatic.** HR enters each person's AL brought forward once (from the Excel tracker). Every later year opens with the previous year's closing balance, up to the optional cap in Settings.
- A request is counted in the leave year it starts in.

**Admin**
- **Employees:** add, edit and deactivate staff; set HOD, roles and AL brought forward. CSV import accepts DD/MM/YYYY dates; there is a template on the import screen.
- **Leave settings:** weekend, probation, annual leave days added per completed month (or the full 12-month amount up front), carry-forward cap, approval stages, and leave types (days, working or calendar days, paid, paid in probation, document required, colour, active).

**Admin page (`/admin`):** with `ADMIN_PASSWORD` set, `/admin` signs in with that password as a hidden admin account. From there you can change settings, set the approval workflow (switch stages on or off and change their order), add employees, and set managers (HOD) and roles. That account is never listed as staff, never approves leave and can't apply for leave itself. It can apply on behalf of an employee. Five wrong passwords lock that address out for 15 minutes, and sessions last 12 hours. Removing `ADMIN_PASSWORD` signs the account out everywhere.

**Roles:** Employee · Head of Dept (anyone set as someone's HOD) · HR · HR Manager · GM · Admin.

## Run it locally

You need Node 20+ and PostgreSQL.

```bash
npm run install:all
cp server/.env.example server/.env        # set DATABASE_URL; add AUTH_MODE=dev for testing
cd server
npx prisma migrate deploy
npm run seed -- --demo                    # leave types, holidays, 10 demo employees
npm run dev                               # API on :4000
# second terminal
cd client && npm run dev                  # app on http://localhost:5173
```

With `AUTH_MODE=dev`, the login page lists employees so you can sign in as anyone (GM, HR Manager, HR, HOD, staff) and walk through the approval chain. This list is ignored when `NODE_ENV=production`.

**Tests:** with the demo data freshly seeded and the server running in dev mode, run `npm test` (64 end-to-end checks covering day counts, accrual, carry-forward, probation, sick-leave bands, each approval stage, stage skipping, permissions, CSV and the calendar). To start over with demo data: `npm run db:reset-demo` (development databases only).

## Going live

### 1. Register the app in Microsoft Entra ID

Do this in the Azure portal under **Entra ID → App registrations → New registration**:
1. Name it *Evertech Leave Hub*, choose *Accounts in this organizational directory only*, and add a **Web** redirect URI: `https://<your-domain>/auth/callback`.
2. Copy the **Application (client) ID** and the **Directory (tenant) ID**.
3. Under **Certificates & secrets**, create a client secret and copy its *value*.
4. The `openid`, `profile` and `email` permissions are enough, and they don't need admin consent.

Put these into `ENTRA_TENANT_ID`, `ENTRA_CLIENT_ID`, `ENTRA_CLIENT_SECRET` and `ENTRA_REDIRECT_URI`.

People are matched by their work email the first time they sign in, then by their Entra object id. Anyone not on the Employees list is turned away with a message to contact HR.

If you'd rather reuse the timesheet app's app registration, add this app's callback URL to it.

### 2. Email

Fill in the `SMTP_*` settings. For Microsoft 365, use a mailbox with SMTP AUTH enabled. Without SMTP settings, emails are only written to the server log.

### 3. Deploy

The server serves the built React app, so it's one service:

```bash
npm run install:all && npm run build      # build
npm start                                 # runs migrations, then starts on $PORT
```

On Render, for example: create a Web Service with build command `npm run install:all && npm run build` and start command `npm start`, plus a PostgreSQL database (Render or Neon), and set the environment variables from `server/.env.example`.

Uploaded documents are stored in `UPLOAD_DIR`, so give it a persistent disk.

Then run `npm --prefix server run seed` once, with `ADMIN_EMAIL` set, to create the leave types, holidays and the first admin.

### 4. Load Evertech's data

1. Sign in as the admin. Go to **Employees → Import CSV** and load the staff list from the Excel tracker (employee no., name, email, department, joining date, HOD code, roles, AL brought forward).
2. Check the HOD for each person and give HR, HR Manager and GM their roles.
3. Check **Holidays** for the year.

## Things to confirm with Evertech HR

- Compassionate leave: a yearly cap? It has none at the moment.
- Carry-forward cap: how many AL days can move into the next year? The default is no cap.
- Annual leave: earned monthly (current setting), or the full year available from January?
- Bereavement: keep 5 days, or split 5 (spouse) / 3 (other relatives) as two leave types?
- Should the same person be able to approve at two stages? Right now, an HR Manager who is also someone's HOD approves both stages.

## Project layout

```
server/
  prisma/schema.prisma    data model
  prisma/seed.ts          leave types, UAE holidays, first admin, demo data
  src/rules.ts            day counting, accrual, carry-forward, pay bands, checks
  src/workflow.ts         approval chain, visibility
  src/auth.ts             Microsoft Entra ID sign-in, sessions
  src/routes/requests.ts  apply, approve, reject, cancel, files, CSV
  src/routes/admin.ts     employees, holidays, leave types, settings, balances, calendar
  tests/api.test.ts       end-to-end checks
client/
  src/pages/              Leave page and tabs, apply form, request panel, employees, settings
  src/styles.css          the look (dark green and gold, as in the reference)
```

## Phase 2 ideas

Attendance, shifts and overtime (already shown as "Soon" in the menu), the UAE indemnity (gratuity) calculator, leave encashment, the ET-F-003 printable form, a Teams notification, and a link that shows approved leave in the timesheet app.
