# Deploying Evertech Leave Hub

Setup: **GitHub** (code) → **Render** (runs the app) → **Neon** (database), at **leave.evertechme.com** (DNS stays at GoDaddy), with **Microsoft 365** sign-in and email.

```
Staff ──► leave.evertechme.com ──(GoDaddy CNAME)──► Render ──► Neon PostgreSQL
                                                       │
                                     Microsoft Entra ID (sign-in) + M365 SMTP (email)
```

Allow about 1–2 hours. Do the steps in order.

---

## Step 0: Choose a plan and gather what you need

**Choose a Render plan**

| | Free | Starter (about $7/month) |
|---|---|---|
| Cost | $0 | about $7/month + about $0.25/month for the disk |
| Sleeps when idle | Yes: about 1 minute to wake after 15 minutes with no visitors | No |
| Uploaded documents | **Lost on every restart or redeploy** | Kept on a disk |
| Shell for commands | No | Yes |

Free is fine for a trial. Use Starter, or change the app to store uploads in the database, before staff rely on it.

**Accounts you need** (turn on two-factor sign-in for each)
- [ ] GitHub: https://github.com
- [ ] Render: https://render.com (sign up with GitHub)
- [ ] Neon: https://neon.tech (sign up with GitHub)
- [ ] An Azure portal admin for Evertech's Microsoft 365: https://portal.azure.com
- [ ] A Microsoft 365 admin: https://admin.microsoft.com
- [ ] The GoDaddy account that holds `evertechme.com`

**Keep a private note** (a password manager, not email or chat) for the values you'll collect:
`DATABASE_URL`, `SESSION_SECRET`, `ENTRA_TENANT_ID`, `ENTRA_CLIENT_ID`, `ENTRA_CLIENT_SECRET`, `SMTP_PASS`.

---

## Step 1: Put the code on GitHub

1. Go to https://github.com/new:
   - **Repository name:** `evertech-leave-hub`
   - **Private**
   - Don't add a README, .gitignore or license.
   - Click **Create repository**.
2. In a terminal on your Mac:
   ```bash
   cd /Users/ebinthomas/Documents/evertech-leave-hub
   git init
   git add .
   git status            # check that no .env file and no node_modules folder is listed
   git commit -m "Initial commit"
   git branch -M main
   git remote add origin https://github.com/<your-username>/evertech-leave-hub.git
   git push -u origin main
   ```
3. Check that no secrets were pushed:
   ```bash
   git ls-files | grep -i "\.env$"     # should print nothing
   ```

---

## Step 2: Create the database (Neon)

**Done already:** the Neon project `evertech-leave` (branch `production`, Frankfurt) is linked to this folder, and the tables are created. Both connection strings are in `.env.local` in the project folder. That file is ignored by git; never commit it.

The app uses two connection strings:

| Variable | Which Neon connection | Used for |
|---|---|---|
| `DATABASE_URL` | **Pooled** (host ends in `-pooler`) | The running app |
| `DATABASE_URL_UNPOOLED` | **Direct** (no `-pooler`) | Database migrations, which run when the server starts |

To see them again: `cat .env.local`, or in Neon click **Connect** and switch **Connection pooling** on for the pooled string or off for the direct one. Save both in your note.

---

## Step 3: Register the app in Microsoft Entra ID (sign-in)

1. Go to https://portal.azure.com, then **Microsoft Entra ID → App registrations → New registration**.
2. Fill in:
   - **Name:** `Evertech Leave Hub`
   - **Supported account types:** *Accounts in this organizational directory only*
   - **Redirect URI:** platform **Web**, URL `https://leave.evertechme.com/auth/callback`
   - Click **Register**.
3. On the **Overview** page, copy:
   - **Application (client) ID**: save it as `ENTRA_CLIENT_ID`
   - **Directory (tenant) ID**: save it as `ENTRA_TENANT_ID`
4. Go to **Authentication → Add URI** and also add
   `https://evertech-leave-hub.onrender.com/auth/callback`.
   This lets you test before the domain works. Click **Save**.
5. Go to **Certificates & secrets → Client secrets → New client secret**:
   - **Description:** `Render`, **Expires:** 24 months, then **Add**
   - Copy the **Value** column right away, since it's shown only once. Save it as `ENTRA_CLIENT_SECRET`.
   - Set a calendar reminder to replace the secret before it expires.
6. Under **API permissions**, `User.Read` is already there. Nothing else is needed.

---

## Step 4: Set up the email mailbox (Microsoft 365 SMTP)

1. Choose the mailbox that sends the emails, such as `leave@evertechme.com`. Create it if it doesn't exist; it needs a licence.
2. Go to https://admin.microsoft.com, then **Users → Active users**, and click the mailbox user. Go to **Mail → Manage email apps** and tick **Authenticated SMTP**. Click **Save changes**.
3. If that account requires MFA or Security Defaults is on, SMTP sign-in will fail. Ask IT to exclude this one mailbox, or skip email for now; the app still works and writes emails to its log.
4. Save the mailbox password as `SMTP_PASS`.

---

## Step 5: Create a session secret

On your Mac:
```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```
Save the output as `SESSION_SECRET`. Never reuse it or share it.

---

## Step 6: Create the web service (Render)

1. In Render, click **New + → Web Service → Build and deploy from a Git repository**, and choose `evertech-leave-hub`.
2. Fill in:

   | Field | Value |
   |---|---|
   | Name | `evertech-leave-hub` |
   | Region | **Frankfurt (EU Central)** |
   | Branch | `main` |
   | Root Directory | *(leave empty)* |
   | Runtime | `Node` |
   | Build Command | `npm --prefix server install --include=dev && npm --prefix client install --include=dev && npm run build` |
   | Start Command | `npm start` |
   | Instance Type | `Free` or `Starter` (see Step 0) |

   The `--include=dev` part is required: without it, the build tools aren't installed and the build fails.

3. **Environment Variables:** click **Add Environment Variable** for each row:

   | Key | Value |
   |---|---|
   | `NODE_VERSION` | `22` |
   | `NODE_ENV` | `production` |
   | `DATABASE_URL` | the **pooled** URL from Step 2 |
   | `DATABASE_URL_UNPOOLED` | the **direct** URL from Step 2 (required, or startup fails) |
   | `APP_URL` | `https://leave.evertechme.com` |
   | `SESSION_SECRET` | from Step 5 |
   | `ENTRA_TENANT_ID` | from Step 3 |
   | `ENTRA_CLIENT_ID` | from Step 3 |
   | `ENTRA_CLIENT_SECRET` | from Step 3 |
   | `ENTRA_REDIRECT_URI` | `https://leave.evertechme.com/auth/callback` |
   | `SMTP_HOST` | `smtp.office365.com` |
   | `SMTP_PORT` | `587` |
   | `SMTP_USER` | `leave@evertechme.com` |
   | `SMTP_PASS` | from Step 4 |
   | `MAIL_FROM` | `Evertech Leave Hub <leave@evertechme.com>` |
   | `MAX_UPLOAD_MB` | `10` |
   | `ADMIN_PASSWORD` | a long random password (12+ characters) for **/admin**. Leave it out to switch /admin off. |
   | `UPLOAD_DIR` | **Starter only:** `/var/data/uploads` (leave it out on Free) |

   **Never add `AUTH_MODE`.**

4. **Advanced:**
   - **Health Check Path:** `/api/health`
   - **Starter only:** **Add Disk**, with name `uploads`, mount path `/var/data`, size `1` GB
   - **Auto-Deploy:** Yes
5. Click **Create Web Service** and watch the **Logs** tab. The first build takes about 3–6 minutes. Wait for **Live**.
6. Open `https://evertech-leave-hub.onrender.com/api/health`. You should see `{"ok":true}`.
   If Render gave you a different `.onrender.com` address, use that one everywhere this guide says `evertech-leave-hub.onrender.com`, including the extra redirect URI from Step 3.4.

---

## Step 7: Load the starting data (one time only)

This creates the leave types, the UAE public holidays and the first admin account. Run it from your Mac; it works on both plans.

```bash
cd /Users/ebinthomas/Documents/evertech-leave-hub/server
set -a && . ../.env.local && set +a     # loads both Neon URLs
ADMIN_EMAIL="hr.manager@evertechme.com" \
ADMIN_NAME="Full Name" \
ADMIN_CODE="10002" \
npm run seed
```

- `ADMIN_EMAIL` must be that person's real Microsoft 365 email.
- **Don't** add `--demo`. That adds fake employees.
- On Starter you can run the same command from the Render **Shell** tab instead, without the `set -a` line.

---

## Step 8: Connect leave.evertechme.com (GoDaddy)

Your email and website records aren't touched. You only add one record.

1. **In Render:** open the service and go to **Settings → Custom Domains → Add Custom Domain**. Enter `leave.evertechme.com` and click **Save**. Note the target it shows, usually `evertech-leave-hub.onrender.com`.
2. **In GoDaddy:** go to https://dcc.godaddy.com, then **Domains → evertechme.com → DNS**.
   - Check **Nameservers** first. If they're GoDaddy's (`ns##.domaincontrol.com`), carry on here. If not, add the record at whichever provider they point to.
   - On **DNS Records**, click **Add New Record**:
     - **Type:** `CNAME`
     - **Name:** `leave`
     - **Value:** `evertech-leave-hub.onrender.com`
     - **TTL:** `1 Hour`
   - Click **Save**. **Don't change or delete any other record.** The MX, TXT and autodiscover records run company email.
3. **Back in Render:** click **Verify**. Wait for **Verified** and **Certificate Issued**, usually 5–30 minutes.
4. Open `https://leave.evertechme.com/api/health`. You should see `{"ok":true}`.

---

## Step 9: Test from start to finish

1. Open `https://leave.evertechme.com` and click **Sign in with Microsoft** as the admin from Step 7.
2. Go to **Employees → Import CSV**, download the template, fill it in from the Excel tracker (employee no., name, email, department, joining date, HOD code, roles, AL brought forward), and upload it.
3. Check each person's **HOD**, and give the **HR**, **HR Manager** and **GM** roles to the right people.
4. Go to **Settings**: check the weekend, probation, approval stages and leave types.
5. Go to **Holidays**: check this year's dates.
6. With a real employee and their HOD, apply for one day of leave, then approve it through every stage (HOD → HR → HR Manager → GM). Check:
   - Each approver gets the email.
   - The balance changes.
   - Attach a document, then open it again later. **On Free, it disappears after the next restart.**
7. Tell staff the address: **https://leave.evertechme.com**

---

## Step 10: Final safety check

- [ ] The GitHub repo is **private**, and `.env` isn't in it.
- [ ] `NODE_ENV=production` is set, and `AUTH_MODE` is **not** set.
- [ ] `SESSION_SECRET` is long and random, and kept only in Render and your password manager.
- [ ] Two-factor sign-in is on for GitHub, Render, Neon, GoDaddy and Azure.
- [ ] There's a reminder to renew the Entra client secret (Step 3.5).
- [ ] When testing is finished, remove the `onrender.com` redirect URI from Azure (Step 3.4).
- [ ] Only HR and admin staff have the Admin, HR and HR Manager roles.
- [ ] Backups are planned (see below).

---

## Day to day

**Deploying a change:** push to GitHub and Render redeploys on its own. Database migrations run when the server starts.
```bash
git add . && git commit -m "Describe the change" && git push
```

**Backups**
- Neon can restore to an earlier point in time; open your project and go to **Backup & Restore**. The free plan keeps a short window.
- Once a month, also take your own copy (needs PostgreSQL tools installed, for example with `brew install libpq`):
  ```bash
  pg_dump "<DATABASE_URL_UNPOOLED>" > leave-backup-$(date +%F).sql
  ```

**Logs:** in Render, open the service and go to **Logs**.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| Build fails with `vite: not found` or `tsc: not found` | The build command is missing `--include=dev` (Step 6). |
| `Missing environment variable SESSION_SECRET` | Add it in Render under **Environment**. |
| `Environment variable not found: DATABASE_URL_UNPOOLED` | Add it in Render (Step 6). |
| Migration error or `prepared statement` error | `DATABASE_URL_UNPOOLED` holds the **pooled** string. It must be the direct one, without `-pooler`. |
| Microsoft error **AADSTS50011** (redirect URI mismatch) | The URI in Azure must exactly match `ENTRA_REDIRECT_URI`, including `https://` and `/auth/callback`. |
| Microsoft error **AADSTS7000215** (invalid secret) | You copied the secret **ID** instead of its **Value**. Create a new secret. |
| "Contact HR" after signing in | That email isn't on the Employees list. Add the person, or check the spelling. |
| No emails arrive | Check the Render logs. **535 authentication** means Authenticated SMTP is off or MFA is blocking it (Step 4). |
| The site takes about a minute to load | That's the Free plan waking up. Upgrade to Starter to stop it. |
| Uploaded documents disappear | Free plan restarts wipe files. Use Starter with a disk, or store uploads in the database. |
| GoDaddy domain won't verify | Check the CNAME name is just `leave`, not `leave.evertechme.com`, and that no other `leave` record exists. Then wait up to an hour. |
