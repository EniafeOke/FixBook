# FixBook Atomic Build Queue (`TASKS.md`)

## Status Checklist
- [ ] T1: App shell, design tokens, mock fixture mode, bottom nav
- [ ] T2: Supabase auth + RLS policies + two-account isolation check
- [ ] T3: Shop profile CRUD
- [ ] T4: Client image compression + New Job form (with local draft recovery & password guard)
- [ ] T5: Job list, status transitions, search, and delete (DB + Storage cleanup)
- [ ] T6: Balance math + Today screen buckets (due, overdue, ready/uncollected, owing)
- [ ] T7: CSV export (UTF-8 BOM + CSV formula-injection guard)
- [ ] T8: Single-archive Drive backup & idempotent restore (with local JSON fallback)
- [ ] T9: Vercel deploy + pre-demo triage

## Pre-Demo Triage
- [ ] Cold start check on mobile viewport (390x844)
- [ ] Error & retry banner visible when network is throttled
- [ ] 60-second intake test with sample phone + photo
- [ ] Backup recording saved (video fallback if live OAuth/Wi-Fi stalls)

---

### T1 — App Shell & Mock Fixtures
- **Goal:** Render mobile-first `Today`, `Jobs`, and `Shop` routes with mock fixture data when `VITE_USE_MOCK_DATA=true`.
- **Files to Touch:** `src/App.tsx`, `src/types/fixbook.ts`, `src/fixtures/jobs.json`, `src/components/BottomNav.tsx`
- **Terminal Commands:** `npm run typecheck && npm run build`

### T2 — Supabase Auth & RLS
- **Goal:** Google sign-in + sign-out; verify Account A cannot read/write Account B's `shops`, `jobs`, or `job-photos` bucket.
- **Files to Touch:** `src/lib/supabase.ts`, `src/context/AuthContext.tsx`, `supabase/migrations/001_init.sql`
- **Terminal Commands:** `npm run typecheck && npm run build`

### T3 — Shop Profile
- **Goal:** Load and upsert shop `name`, `phone`, `address` scoped to `auth.uid()`.
- **Files to Touch:** `src/pages/ShopPage.tsx`, `src/services/shops.ts`
- **Terminal Commands:** `npm run typecheck && npm run build`

### T4 — Compressed Photo + New Job Intake
- **Goal:** Compress uploaded/camera photos client-side (max width ~1024px, JPEG ~0.75), compute SHA-256, persist draft locally, block password fields, save job + photo.
- **Files to Touch:** `src/lib/image.ts`, `src/components/JobFormModal.tsx`, `src/services/jobs.ts`
- **Terminal Commands:** `npm run typecheck && npm run build`

### T5 — Job List, Status, Search & Delete
- **Goal:** Filter by status, search by name/phone/device, advance status, delete job + corresponding Storage object.
- **Files to Touch:** `src/pages/JobsPage.tsx`, `src/components/JobCard.tsx`, `src/services/jobs.ts`
- **Terminal Commands:** `npm run typecheck && npm run build`

### T6 — Money Math & Today Screen
- **Goal:** Auto-calculate balance and render Due Today, Overdue, Ready Uncollected, and Owing sections with `₦` tabular formatting.
- **Files to Touch:** `src/pages/TodayPage.tsx`, `src/lib/money.ts`
- **Terminal Commands:** `npm run typecheck && npm run build`

### T7 — CSV Export
- **Goal:** Export visible/all jobs as downloadable `.csv` with formula-injection escaping (`'`, `=`, `+`, `-`, `@` prefix guard).
- **Files to Touch:** `src/lib/csv.ts`, `src/pages/JobsPage.tsx`
- **Terminal Commands:** `npm run typecheck && npm run build`

### T8 — Single-Archive Drive Backup & Restore
- **Goal:** Build `fixbook-backup-v1.json` archive, upload/update via `drive.file` scope, restore via `upsert` on `job_id` + skip unchanged photos by `photo_sha256`; include local JSON export/import fallback.
- **Files to Touch:** `src/lib/googleDrive.ts`, `src/services/backup.ts`, `src/pages/ShopPage.tsx`
- **Terminal Commands:** `npm run typecheck && npm run build`

### T9 — Vercel Deploy & Smoke Check
- **Goal:** Deploy to Vercel, confirm `VITE_*` env vars, run the 5-step demo flow end-to-end.
- **Files to Touch:** `vercel.json`, `README.md`
- **Terminal Commands:** `npm run build`
