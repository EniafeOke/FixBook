-- FixBook initial schema: shops, jobs, job-photos bucket, RLS policies (T2)
-- Every row is scoped to auth.uid(). No device password/PIN columns exist.

create extension if not exists pgcrypto;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- shops: one profile per signed-in owner, keyed by auth.users.id
create table if not exists public.shops (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null,
  phone text,
  address text,
  updated_at timestamptz not null default now()
);

-- jobs: repair jobs owned by a single account
create table if not exists public.jobs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  customer_name text not null,
  customer_phone text not null,
  device_model text not null,
  photo_path text,
  photo_sha256 text,
  accessories text,
  fault text not null,
  job_type text not null default 'hardware'
    check (job_type in ('hardware', 'software', 'both')),
  data_to_keep text,
  backup_status text
    check (backup_status in ('not_started', 'backed_up', 'declined', 'skipped')),
  status text not null default 'waiting'
    check (status in ('waiting', 'fixing', 'waiting_for_part', 'ready', 'collected')),
  due_date date,
  price_ngn integer not null default 0 check (price_ngn >= 0),
  deposit_ngn integer not null default 0 check (deposit_ngn >= 0),
  collected_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists jobs_owner_id_idx on public.jobs (owner_id);
create index if not exists jobs_owner_status_idx on public.jobs (owner_id, status);
create index if not exists jobs_owner_due_date_idx on public.jobs (owner_id, due_date);

drop trigger if exists shops_set_updated_at on public.shops;
create trigger shops_set_updated_at
  before update on public.shops
  for each row execute function public.set_updated_at();

drop trigger if exists jobs_set_updated_at on public.jobs;
create trigger jobs_set_updated_at
  before update on public.jobs
  for each row execute function public.set_updated_at();

-- Row-Level Security
alter table public.shops enable row level security;
alter table public.jobs enable row level security;

revoke all on public.shops from anon;
revoke all on public.jobs from anon;
grant select, insert, update, delete on public.shops to authenticated;
grant select, insert, update, delete on public.jobs to authenticated;

-- shops policies: owner is the row id
drop policy if exists "shops_select_own" on public.shops;
create policy "shops_select_own"
  on public.shops for select
  to authenticated
  using (id = auth.uid());

drop policy if exists "shops_insert_own" on public.shops;
create policy "shops_insert_own"
  on public.shops for insert
  to authenticated
  with check (id = auth.uid());

drop policy if exists "shops_update_own" on public.shops;
create policy "shops_update_own"
  on public.shops for update
  to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

drop policy if exists "shops_delete_own" on public.shops;
create policy "shops_delete_own"
  on public.shops for delete
  to authenticated
  using (id = auth.uid());

-- jobs policies: owner is owner_id
drop policy if exists "jobs_select_own" on public.jobs;
create policy "jobs_select_own"
  on public.jobs for select
  to authenticated
  using (owner_id = auth.uid());

drop policy if exists "jobs_insert_own" on public.jobs;
create policy "jobs_insert_own"
  on public.jobs for insert
  to authenticated
  with check (owner_id = auth.uid());

drop policy if exists "jobs_update_own" on public.jobs;
create policy "jobs_update_own"
  on public.jobs for update
  to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

drop policy if exists "jobs_delete_own" on public.jobs;
create policy "jobs_delete_own"
  on public.jobs for delete
  to authenticated
  using (owner_id = auth.uid());

-- Private storage bucket for compressed drop-off photos
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('job-photos', 'job-photos', false, 5242880, array['image/jpeg'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- Object paths are job-photos/{owner_id}/{job_id}.jpg; the first folder must be auth.uid()
drop policy if exists "job_photos_select_own" on storage.objects;
create policy "job_photos_select_own"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'job-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "job_photos_insert_own" on storage.objects;
create policy "job_photos_insert_own"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'job-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "job_photos_update_own" on storage.objects;
create policy "job_photos_update_own"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'job-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'job-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "job_photos_delete_own" on storage.objects;
create policy "job_photos_delete_own"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'job-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
