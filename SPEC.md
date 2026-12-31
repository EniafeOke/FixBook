# FixBook — Single Source of Truth (`SPEC.md`)

## 1. Problem & Goal
FixBook is a mobile-first repair job book for solo phone/computer technicians and small shops in Nigeria. It tracks every device, drop-off condition photo, software backup status, accessories, due date, and Naira (`₦`) deposit/balance in one place—without customer logins, payments, chat, or AI diagnosis.

## 2. Target Builder & Deployment
- **Primary Builder:** Freebuff (scoped vertical-slice execution)
- **Hosting:** Vercel (SPA/Vite build with client-side env vars)
- **Backend/Auth:** Supabase (Google OAuth, Postgres with RLS, Storage for compressed drop-off photos)
- **Backup Target:** Google Drive API (`drive.file` scope only, requested on first backup/restore tap)

## 3. 2-Minute Happy Path & Cut-Line Rule
1. Sign in with Google -> land on **Today** screen.
2. Tap **+ New Job** -> enter customer name/phone, device model, compressed photo, accessories, fault, job type (`software` with data-to-keep + backup status), price `₦`, and deposit `₦` (balance auto-computes).
3. Move job to `ready` -> verify it surfaces in **Ready / Uncollected** on **Today**.
4. Tap **Backup to Drive** -> upload single versioned archive (`fixbook-backup-v1.json` / bundle manifest + compressed photo payloads).
5. Delete the job -> tap **Restore from Drive** -> verify idempotent `upsert` restores the job and photo with zero duplicates.

**Cut-Line / Feature-Freeze Rule:**
- If Google Drive OAuth/restore is still flaky past the **Restore Gate**, keep **Local JSON Backup/Restore + CSV Export** enabled as the primary demo path and ship Drive as a toggleable beta banner rather than blocking the demo.

## 4. Scope
### MVP (V1 — Must-Haves)
- Google sign-in via Supabase with per-owner Row-Level Security (RLS)
- Shop profile (`name`, `phone`, `address`)
- Job CRUD: customer name & phone, device model, compressed photo, accessories, fault, due date
- Job type: `hardware | software | both` (`software` captures `data_to_keep` and `backup_status`)
- Status workflow: `waiting | fixing | waiting_for_part | ready | collected`
- Money math: `balance = Math.max(0, price_ngn - deposit_ngn)`
- **Today** screen: due today, overdue, ready-but-uncollected, owing balance
- Search by customer name, phone, or device model
- Single-archive Drive backup & restore (idempotent `upsert` by `job_id` + photo checksum)
- **CSV export** (UTF-8 BOM, formula-injection escaped)
- Customer record deletion (DB row + Storage object cleanup)
- Zero device passwords stored (explicit UI guard + no DB column)

### Phase 2 (Nice-to-Haves / Later)
- Printable/shareable drop-off slip
- Warranty tracking
- Parts cost & net profit
- Multi-staff accounts & roles
- Full offline background sync queue (beyond local form-draft recovery)
- `.xlsx` workbook export

### Out of Scope
- Customer logins, customer messaging/SMS/WhatsApp automation, in-app payments, chat, AI diagnosis.

## 5. Design System
- **Mode:** Clean light-first mobile UI with high-contrast status pills.
- **Color Tokens:**
  - Background: `#F8FAFC` (`bg-slate-50`)
  - Surface: `#FFFFFF` (`bg-white`)
  - Primary Accent: `#0F172A` (`bg-slate-900`) / Action `#2563EB` (`bg-blue-600`)
  - Border: `#E2E8F0` (`border-slate-200`)
  - Status badges: `waiting` (slate), `fixing` (amber), `waiting_for_part` (orange), `ready` (emerald), `collected` (zinc)
- **Typography:** `Plus Jakarta Sans` or `Inter` (geometric sans), tabular numerals (`tabular-nums`) for `₦` amounts.
- **Component Rules:** Sticky bottom nav (`Today`, `Jobs`, `Shop`) on mobile; minimum `44px` tap targets; draft auto-save before submit so poor network never eats a 60-second intake.

## 6. Data & API Schema
### `shops`
- `id` (uuid, PK, references `auth.users.id`)
- `name` (text, not null)
- `phone` (text)
- `address` (text)
- `updated_at` (timestamptz)

### `jobs`
- `id` (uuid, PK)
- `owner_id` (uuid, FK -> `auth.users.id`, indexed)
- `customer_name` (text, not null)
- `customer_phone` (text, not null)
- `device_model` (text, not null)
- `photo_path` (text) — Supabase Storage path (`job-photos/{owner_id}/{job_id}.jpg`)
- `photo_sha256` (text) — for idempotent restore dedupe
- `accessories` (text)
- `fault` (text, not null)
- `job_type` (`hardware | software | both`)
- `data_to_keep` (text)
- `backup_status` (`not_started | backed_up | declined | skipped`)
- `status` (`waiting | fixing | waiting_for_part | ready | collected`)
- `due_date` (date)
- `price_ngn` (integer, default 0)
- `deposit_ngn` (integer, default 0)
- `collected_at` (timestamptz)
- `created_at` (timestamptz, default now())
- `updated_at` (timestamptz, default now())

### Single Backup Archive Schema (`fixbook-backup-v1.json`)
```json
{
  "schema_version": 1,
  "exported_at": "2026-12-31T12:00:00.000Z",
  "shop": { "name": "", "phone": "", "address": "" },
  "jobs": [
    {
      "id": "uuid",
      "updated_at": "ISO",
      "photo_sha256": "hex",
      "photo_data_url": "data:image/jpeg;base64,..."
    }
  ]
}
