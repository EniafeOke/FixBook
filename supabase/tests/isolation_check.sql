-- FixBook two-account isolation check (T2)
-- Verifies that Account B cannot read or write Account A's shops, jobs, or job-photos objects.
--
-- Run against a Supabase database (SQL editor or psql) after 001_init.sql:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/isolation_check.sql
-- Everything runs in one transaction and is rolled back, so no test data is kept.
-- Any isolation failure raises an exception and the script exits with an error.

begin;

insert into auth.users (
  id,
  instance_id,
  aud,
  role,
  email,
  encrypted_password,
  email_confirmed_at,
  raw_app_meta_data,
  raw_user_meta_data,
  created_at,
  updated_at
)
values
  (
    '00000000-0000-4000-8000-00000000000a',
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    'fixbook-rls-a@example.test',
    '',
    now(),
    '{"provider":"google","providers":["google"]}',
    '{}',
    now(),
    now()
  ),
  (
    '00000000-0000-4000-8000-00000000000b',
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    'fixbook-rls-b@example.test',
    '',
    now(),
    '{"provider":"google","providers":["google"]}',
    '{}',
    now(),
    now()
  )
on conflict (id) do nothing;

-- ---------------------------------------------------------------
-- Act as Account A and create rows
-- ---------------------------------------------------------------
select set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated","aud":"authenticated"}',
  true
);
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000a', true);
set local role authenticated;

insert into public.shops (id, name, phone, address)
values (
  '00000000-0000-4000-8000-00000000000a',
  'Account A Shop',
  '08030000001',
  'Lagos'
);

insert into public.jobs (
  id,
  owner_id,
  customer_name,
  customer_phone,
  device_model,
  fault,
  job_type,
  status,
  due_date,
  price_ngn,
  deposit_ngn
)
values (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '00000000-0000-4000-8000-00000000000a',
  'Customer A',
  '08030000002',
  'iPhone 12',
  'Cracked screen',
  'hardware',
  'ready',
  '2026-12-31',
  45000,
  20000
);

insert into storage.objects (bucket_id, name, owner, owner_id)
values (
  'job-photos',
  '00000000-0000-4000-8000-00000000000a/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.jpg',
  '00000000-0000-4000-8000-00000000000a',
  '00000000-0000-4000-8000-00000000000a'
);

do $$
begin
  if (select count(*) from public.shops) <> 1 then
    raise exception 'SETUP FAIL: Account A should see its own shop';
  end if;
  if (select count(*) from public.jobs) <> 1 then
    raise exception 'SETUP FAIL: Account A should see its own job';
  end if;
  if (select count(*) from storage.objects where bucket_id = 'job-photos') <> 1 then
    raise exception 'SETUP FAIL: Account A should see its own photo object';
  end if;
end;
$$;

-- ---------------------------------------------------------------
-- Switch to Account B and verify full isolation
-- ---------------------------------------------------------------
reset role;

select set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-4000-8000-00000000000b","role":"authenticated","aud":"authenticated"}',
  true
);
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000b', true);
set local role authenticated;

do $$
declare
  affected integer;
  blocked boolean;
  account_a constant uuid := '00000000-0000-4000-8000-00000000000a';
  job_a constant uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  photo_a constant text := '00000000-0000-4000-8000-00000000000a/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.jpg';
begin
  -- Reads: Account B must see zero of Account A's rows
  if (select count(*) from public.shops) <> 0 then
    raise exception 'RLS FAIL: Account B can read Account A shops';
  end if;

  if (select count(*) from public.jobs) <> 0 then
    raise exception 'RLS FAIL: Account B can read Account A jobs';
  end if;

  if (select count(*) from storage.objects where bucket_id = 'job-photos') <> 0 then
    raise exception 'RLS FAIL: Account B can read Account A photos';
  end if;

  -- Inserts into Account A's scope must be rejected by RLS
  blocked := false;
  begin
    insert into public.shops (id, name) values (account_a, 'Intruder Shop');
  exception when insufficient_privilege then
    blocked := true;
  end;
  if not blocked then
    raise exception 'RLS FAIL: Account B can insert a shop for Account A';
  end if;

  blocked := false;
  begin
    insert into public.jobs (owner_id, customer_name, customer_phone, device_model, fault)
    values (account_a, 'Intruder', '000', 'Unknown', 'Injected');
  exception when insufficient_privilege then
    blocked := true;
  end;
  if not blocked then
    raise exception 'RLS FAIL: Account B can insert a job for Account A';
  end if;

  blocked := false;
  begin
    insert into storage.objects (bucket_id, name)
    values ('job-photos', '00000000-0000-4000-8000-00000000000a/intruder.jpg');
  exception when insufficient_privilege then
    blocked := true;
  end;
  if not blocked then
    raise exception 'RLS FAIL: Account B can upload a photo into Account A folder';
  end if;

  -- Updates and deletes must affect zero of Account A's rows
  update public.shops set name = 'Hacked' where id = account_a;
  get diagnostics affected = row_count;
  if affected <> 0 then
    raise exception 'RLS FAIL: Account B can update Account A shop';
  end if;

  delete from public.shops where id = account_a;
  get diagnostics affected = row_count;
  if affected <> 0 then
    raise exception 'RLS FAIL: Account B can delete Account A shop';
  end if;

  update public.jobs set status = 'collected' where id = job_a;
  get diagnostics affected = row_count;
  if affected <> 0 then
    raise exception 'RLS FAIL: Account B can update Account A job';
  end if;

  delete from public.jobs where id = job_a;
  get diagnostics affected = row_count;
  if affected <> 0 then
    raise exception 'RLS FAIL: Account B can delete Account A job';
  end if;

  delete from storage.objects where bucket_id = 'job-photos' and name = photo_a;
  get diagnostics affected = row_count;
  if affected <> 0 then
    raise exception 'RLS FAIL: Account B can delete Account A photo';
  end if;

  raise notice 'PASS: Account B cannot read or write Account A shops, jobs, or job-photos';
end;
$$;

reset role;
rollback;
