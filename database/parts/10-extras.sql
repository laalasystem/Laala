-- BizDesk · Phase 2 extras (Dec 2026): clothing store and supermarket tools. Safe to run again.

-- products: markdown ("was" price), cartons, wholesale price
alter table menu_items add column if not exists was_price numeric,
                       add column if not exists pack_size numeric,          -- pieces in a carton
                       add column if not exists pack_price numeric,         -- price of a whole carton
                       add column if not exists wholesale_price numeric;    -- price of one piece for wholesale customers
-- a bill line sold by the carton takes pack_size pieces out of stock for each one
alter table order_items add column if not exists per numeric;
-- "Keep it for me" (layaway): {due, reserved}; wholesale bills; exchanges and returns
alter table orders add column if not exists layaway jsonb,
                   add column if not exists wholesale boolean not null default false,
                   add column if not exists returns jsonb,                  -- on the old sale: [{line_id, qty, at, by}]
                   add column if not exists return_of uuid;                 -- on the new bill: the sale it exchanges
-- customers: their sizes, for new-arrival messages
alter table customers add column if not exists sizes text;

-- tailoring orders: measurements, stages, deposit and balance
do $$
declare t text;
begin
  foreach t in array array['tailoring_jobs'] loop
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
alter table tailoring_jobs add column if not exists number text, add column if not exists customer_id uuid,
  add column if not exists name text, add column if not exists phone text, add column if not exists garment text,
  add column if not exists style text, add column if not exists fabric text, add column if not exists measurements jsonb not null default '{}'::jsonb,
  add column if not exists price numeric not null default 0, add column if not exists currency text not null default 'USD',
  add column if not exists paid_usd numeric not null default 0, add column if not exists due date,
  add column if not exists stage text not null default 'measured', add column if not exists stages jsonb not null default '{}'::jsonb,
  add column if not exists note text;
-- payments for tailoring jobs (deposit and balance)
alter table payments add column if not exists job_id uuid;
