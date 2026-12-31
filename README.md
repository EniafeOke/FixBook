# FixBook

A mobile-first repair job book for solo phone/computer technicians and small shops.
Track devices, drop-off photos, accessories, due dates, deposits, and Naira (`₦`) balances.

See `SPEC.md` for the full product spec and `TASKS.md` for the build queue.

## Stack

- Vite + React + TypeScript (plain CSS tokens, no UI kit)
- Supabase (Google sign-in, Postgres with RLS, Storage `job-photos` bucket)
- Google Drive API (`drive.file` scope) for one backup file, plus local JSON backup/restore
- Vercel for hosting

## Environment variables

Copy `.env.example` to `.env.local` and fill in the values.
Only `VITE_*` client-side values are used. Never put secrets in this repo.

| Variable | Required | Purpose |
| --- | --- | --- |
| `VITE_USE_MOCK_DATA` | No | `true` runs the app on fixture jobs with no backend. Default `false`. |
| `VITE_APP_NAME` | No | App title. Default `FixBook`. |
| `VITE_SUPABASE_URL` | Real mode | Supabase project URL. |
| `VITE_SUPABASE_ANON_KEY` | Real mode | Supabase anon (public) key. |
| `VITE_GOOGLE_CLIENT_ID` | Drive backup | Google OAuth Web client ID for the Drive token flow. |
| `VITE_GOOGLE_DRIVE_BACKUP_FILENAME` | No | Drive file name. Default `fixbook-backup-v1.json`. |
| `VITE_ENABLE_DRIVE_BACKUP` | No | Set to `false` to hide Drive backup. Default on. |

If `VITE_USE_MOCK_DATA=true`, auth and Supabase are skipped.
If mock mode is off and Supabase is not configured, the app shows a setup message.

## Local run

```bash
npm install
npm run dev
```

Checks:

```bash
npm run typecheck
npm run build
npm run preview
```

Routes are hash-based: `#/today`, `#/jobs`, `#/shop`.

## Backend setup (Supabase)

1. Create a Supabase project.
2. Open the SQL editor and run `supabase/migrations/001_init.sql`.
   It creates the `shops` and `jobs` tables, the private `job-photos` bucket, and RLS policies.
3. In Authentication -> Providers, enable Google and add your Google OAuth client ID and secret.
4. In Authentication -> URL Configuration, set the Site URL and add redirect URLs for your
   local and Vercel origins (for example `http://localhost:5173` and `https://<your-app>.vercel.app`).
5. Optional isolation check: run `supabase/tests/isolation_check.sql`.
   It checks that one account cannot read or write another account's rows. The script rolls back.

## Google Drive backup setup

1. In Google Cloud Console, enable the Google Drive API.
2. Create an OAuth 2.0 Client ID of type "Web application".
3. Add authorized JavaScript origins: `http://localhost:5173` and your Vercel URL.
4. Set `VITE_GOOGLE_CLIENT_ID` to that client ID.
5. The app asks for the `drive.file` scope only, on the first backup or restore tap.
   Files are stored in My Drive under the file name in `VITE_GOOGLE_DRIVE_BACKUP_FILENAME`.
   The access token stays in memory only.

## Deploy to Vercel

1. Import this repository in Vercel. `vercel.json` sets the Vite framework, the build command,
   the `dist` output folder, and an SPA rewrite to `index.html`.
2. Add the `VITE_*` variables from the table above in Project Settings -> Environment Variables.
   Set them for Production (and Preview if needed). `VITE_*` values are baked in at build time,
   so redeploy after you change them.
3. Deploy.
4. Add the Vercel URL to the Supabase redirect URLs and the Google OAuth authorized origins.

## Demo flow (smoke check)

Run this flow in real mode after deploy, on a mobile viewport (390x844):

1. Sign in with Google and land on **Today**.
2. Tap **+ New Job**, enter customer name and phone, device model, a compressed photo,
   accessories, fault, job type (`software` with data to keep and backup status), price `₦`,
   and deposit `₦`. Check that the balance computes.
3. Move the job to `ready`. Check that it appears in **Ready / Uncollected** on **Today**.
4. Open **Shop** and tap **Backup to Drive**. Check that `fixbook-backup-v1.json` exists in Drive.
5. Delete the job in **Jobs**. Then tap **Restore from Drive**. Check that the job and its photo
   come back with no duplicates.

Fallbacks if Supabase or Drive is unreachable:

- Local JSON backup export and import are always available in **Shop** -> Backup & restore.
- CSV export is available in **Jobs**.
- `VITE_USE_MOCK_DATA=true` shows fixture jobs for UI checks without a backend.
