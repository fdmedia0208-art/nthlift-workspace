# NthLift Workspace

The internal app the NthLift team uses to assign, track, review and approve creative work (reels, carousels, statics, scripts, shoots) across clients.

**Stack:** Next.js 16 (App Router, TypeScript, Server Actions), Tailwind CSS 4, Radix UI primitives, Supabase (PostgreSQL, Auth, Storage, Realtime), deployable to Vercel.

---

## 1. What's inside

| Area | What it does |
|---|---|
| **Quick Assign** | The **+ Create Task** button (or press **C**) opens on any page. Only title, category, assignee and deadline are required. It has searchable dropdowns, a "recent clients" list, one-click deadline presets, template chips, primary owner plus collaborators, optional reference link and files, and fields specific to each category. **Create another** keeps the client, assignee and deadline, so you can assign the next task right away. **Ctrl + Enter** assigns. **Bulk Assign** creates many tasks in one table. |
| **Workflow** | Draft → Assigned → Acknowledged → In Progress → Internal Review → Revision Required → Resubmitted → Approved → Completed. You change status from a dropdown or by dragging cards on the Kanban board. The database checks every move. Employees can't approve their own work. A revision request needs written feedback. |
| **Dashboards** | The manager dashboard shows 8 live counters, Today's Priorities (overdue, due today, waiting for approval, urgent, recently assigned), a stage chart, an activity feed and team performance. The employee dashboard shows their own counters, a workload bar and cards with Start / Status / Upload / Comment buttons. |
| **Submissions** | Files go to private storage, or people can submit Google Drive / Dropbox / OneDrive links. Versions are kept as Version 1 → Revision 1 → Revision 2… and the approved version is **locked**. Files are grouped as Reference, Working, Final submission and Revision. |
| **Review Center** | A queue of pending submissions with Approve, Request revision (feedback required, with suggestion chips) and Add feedback, plus earlier versions. |
| **Comments** | Threaded replies, @mentions, file and link attachments, manager-only internal notes, feedback, and employees' "request clarification". Each task has a full activity timeline. |
| **Notifications** | In-app, updated live. Each person chooses which types they get. Email is optional (Resend). There are deadline reminders 24h ahead and automatic overdue alerts. |
| **Clients** | Each client has a workspace with counts by stage and category, full task history, brand guidelines, a reference folder, a logo and an account manager. |
| **Calendar** | Day, week and month views, colour-coded as overdue, today, tomorrow, upcoming or done. Uses the company timezone (default **Asia/Dubai**). |
| **Team** | Performance per person taken from real task records: assigned, completed, pending, overdue, revision rounds, average completion time and on-time %. Workload is estimated open hours compared with weekly capacity. Output is weighted by category complexity. |
| **Reports** | Daily, weekly and monthly reports, exported as **PDF, Excel and CSV**. |
| **Settings** | Company name, logo and colours; timezone; workflow and priority labels; users (create, invite, deactivate, delete); teams; a **roles & permissions matrix**; categories with a custom-field builder, default hours and complexity weight; templates; the audit log; integration status; and removing demo data. |

## 2. Security model

- Every table has **Row Level Security**. Employees can see only tasks they're assigned to, plus the clients, files, comments and timeline of those tasks. Team leads also see their team's tasks. Admins see everything.
- All workflow writes (`create_task`, `change_task_status`, `submit_work`, `review_submission`, `reassign_task`) are `SECURITY DEFINER` Postgres functions that check permissions on the server. A trigger stops anyone from changing a task's status directly.
- A role is only accepted from `app_metadata`, which only the service role can set. A self-signup can't make itself an admin. The first account ever created becomes Super Admin, and the last Super Admin can't be demoted.
- Files sit in a **private** bucket. Storage policies reuse the task-visibility check, and downloads use signed URLs that expire after 10 minutes. Locked (approved) files can't be deleted.
- Server actions check permissions again and validate every input with Zod.

## 3. Setup (about 15 minutes)

### 3.1 Create the Supabase project
1. Create a project at https://supabase.com. Choose a region near Dubai, such as *Middle East (Bahrain)* or *Central EU*.
2. **Run the migrations**, in order. Use one of these two methods:
   - **SQL editor:** paste and run each file in `supabase/migrations/` (0001 → 0005).
   - **CLI:** `npx supabase link --project-ref <ref>`, then `npx supabase db push`.
3. **Authentication → Providers → Email:** keep email/password on. **Turn off "Allow new users to sign up"**, because accounts are created by admins.
4. **Authentication → URL configuration:** set Site URL to your app URL. Add `https://YOUR-APP/auth/callback` to the redirect URLs.
5. Optional: **Database → Extensions → enable `pg_cron`**, then re-run migration `0004`. Overdue checks will then run every 15 minutes inside the database.

### 3.2 Create the first Super Admin
In **Authentication → Users → Add user**, create your own account and tick *Auto confirm*. **The first account ever created becomes Super Admin automatically.** After that, add everyone else from **Settings → Users & teams** in the app.

### 3.3 Run locally
```bash
cp .env.example .env.local   # fill in the values
npm install
npm run dev                   # http://localhost:3000
```

### 3.4 Deploy to Vercel
1. Push this folder to a Git repo and import it in Vercel, or run `npx vercel`.
2. Add the environment variables below in **Project → Settings → Environment Variables**.
3. Deploy. `vercel.json` sets up a daily cron that calls `/api/cron` (the Hobby plan allows daily crons). For faster email delivery, use Vercel Pro with an hourly schedule, or have any external scheduler call `GET /api/cron` with `Authorization: Bearer $CRON_SECRET`.

## 4. Credentials you need to provide

| Variable | Where to get it | Required? |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase → Project Settings → API | **Yes** |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | same page (anon / publishable key) | **Yes** |
| `SUPABASE_SERVICE_ROLE_KEY` | same page, **server only, never share** | Needed to create, invite or delete users from the app and to run the demo scripts |
| `NEXT_PUBLIC_APP_URL` | your deployed URL | Yes, for invite and reset links |
| `CRON_SECRET` | any long random string | Yes, to protect `/api/cron` |
| `RESEND_API_KEY`, `EMAIL_FROM` | https://resend.com, using a verified domain such as nthlift.com | Optional. Email stays off until these are set **and** email is enabled in Settings |

If the Supabase variables are missing, the app shows a **Setup required** screen. It never fakes data. **Settings → Integrations** shows what is actually connected.

## 5. Demo data (optional)
```bash
node --env-file=.env.local scripts/seed-demo.mjs    # 6 demo users, 3 clients, 7 tasks (all flagged as demo)
node --env-file=.env.local scripts/remove-demo.mjs  # or: Settings → Company → "Remove all demo data"
```
The default demo password is `NthLift-Demo-2026`. You can override it with `DEMO_PASSWORD`.

## 6. Tests
`tests/db/run.mjs` runs the 12 required scenarios and about 85 more security and workflow checks. They run against a real PostgreSQL 16 server, using a stand-in for Supabase's auth and storage schema. Every query runs as an `authenticated` user through RLS, the same way the Supabase API does.
```bash
# needs a local Postgres on port 54322 (any empty database)
tests/db/reset.sh && npm run test:db     # → 97 passed, 0 failed
```
`npm run typecheck` and `npm run build` must pass before deploying.

## 7. File storage limits
- The app's default limit is 500 MB per file. You can change it in Settings → Company, and the bucket is created with 500 MB.
- On **Supabase Free**, the platform caps uploads at **50 MB per file**. On Pro and above, raise the global limit in *Storage → Settings*.
- For large video masters, employees attach **Drive, Dropbox, OneDrive or Frame.io links**. These are first-class submissions with versions.

## 8. Project structure
```
supabase/migrations/   0001 schema · 0002 workflow logic & automations · 0003 RLS · 0004 storage & cron · 0005 reference data
src/app/(app)/         dashboard, my-tasks, tasks (+[id]), quick-assign, clients (+[id]), team, calendar, review, reports, notifications, settings/*
src/app/actions/       server actions (tasks, clients/profile/notifications, settings/users)
src/app/api/           /api/reports/export (PDF/XLSX/CSV), /api/cron
src/components/        ui primitives, app shell, task form / views / detail parts, charts
src/lib/               supabase clients, session & permissions, data access, dates/timezone, reports
tests/db/              Supabase stub + scenario tests
scripts/               demo seed / removal
```

## 9. Notes and known limits
- The workflow steps are fixed so approval rules stay secure. Their **labels** can be renamed in Settings.
- PDF export uses standard Latin fonts. Task titles written in Tamil or Malayalam script will look correct in Excel and CSV but not in the PDF.
- Realtime refresh needs Supabase Realtime. The migration adds the tables to the `supabase_realtime` publication automatically.
