-- BizDesk · pharmacy insurance claims (Dec 2026). Safe to run again.
-- A sale (or part of it) can be charged to an insurance company; the pharmacy claims it later.
alter table payments add column if not exists insurer text,
                     add column if not exists patient text,
                     add column if not exists claim_id uuid;
do $$
declare t text;
begin
  foreach t in array array['claims'] loop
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
  end loop;
end $$;
-- one claim sheet sent to one insurance company: status sent → paid
alter table claims add column if not exists number text, add column if not exists insurer text,
  add column if not exists amount_usd numeric not null default 0, add column if not exists patients int not null default 0,
  add column if not exists status text not null default 'sent', add column if not exists sent_at timestamptz,
  add column if not exists paid_at timestamptz, add column if not exists paid_usd numeric, add column if not exists note text;
