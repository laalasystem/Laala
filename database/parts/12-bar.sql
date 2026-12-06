-- BizDesk · bar tools (Dec 2026). Safe to run again.
-- Tabs, crates and empties with deposits, the night count of bottles, gate fees, happy hour.

-- A helper used from now on: make a new business table with the usual columns, sync index,
-- updated_at trigger, row security (own business only), no deletes, and realtime.
create or replace function add_biz_table(t text) returns void
language plpgsql as $$
begin
  execute format($f$create table if not exists %I (
    id uuid primary key default gen_random_uuid(),
    business_id uuid not null references businesses(id) default my_business(),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    deleted boolean not null default false,
    created_by text, device text)$f$, t);
  execute format('create index if not exists %I on %I (business_id, updated_at)', t || '_sync', t);
  execute format('drop trigger if exists %I on %I', t || '_touch', t);
  execute format('create trigger %I before insert or update on %I for each row execute function touch()', t || '_touch', t);
  execute format('alter table %I enable row level security', t);
  execute format('drop policy if exists %I on %I', t || '_read', t);
  execute format('create policy %I on %I for select using (business_id = my_business())', t || '_read', t);
  execute format('drop policy if exists %I on %I', t || '_add', t);
  execute format('create policy %I on %I for insert with check (business_id = my_business())', t || '_add', t);
  execute format('drop policy if exists %I on %I', t || '_change', t);
  execute format('create policy %I on %I for update using (business_id = my_business()) with check (business_id = my_business())', t || '_change', t);
  execute format('grant select, insert, update on %I to authenticated', t);
  execute format('revoke delete on %I from authenticated, anon', t);
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = t) then
    execute format('alter publication supabase_realtime add table %I', t);
  end if;
end $$;
revoke all on function add_biz_table(text) from public, anon, authenticated;

-- a bar tab: customer name, phone and spending limit on the open bill
alter table orders add column if not exists tab jsonb;

-- crates and empties: kind out (customer took crates and paid a deposit), back (brought them back,
-- deposit returned), to_supplier (empties sent back to the drinks company), count (empties counted here)
select add_biz_table('empties');
alter table empties add column if not exists kind text not null default 'count',
  add column if not exists crates numeric not null default 0, add column if not exists bottles numeric not null default 0,
  add column if not exists amount numeric not null default 0, add column if not exists currency text not null default 'LRD',
  add column if not exists customer text, add column if not exists phone text, add column if not exists ref text,
  add column if not exists out_id uuid, add column if not exists settled boolean not null default false,
  add column if not exists by_name text, add column if not exists at timestamptz not null default now();
alter table payments add column if not exists empties_id uuid;

-- the night count: bottles counted at closing against what the system expected
select add_biz_table('night_counts');
alter table night_counts add column if not exists day date, add column if not exists lines jsonb not null default '[]'::jsonb,
  add column if not exists missing_usd numeric not null default 0, add column if not exists by_name text,
  add column if not exists at timestamptz not null default now();
