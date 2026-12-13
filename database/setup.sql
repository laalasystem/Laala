-- LaaLa database setup. Paste ALL of this into Supabase → SQL Editor → New query → Run.
-- Safe to run again: it only adds what is missing. Built from database/parts/ by build.sh.

-- ===================== parts/01-schema.sql =====================
-- =====================================================================
-- LaaLa  ·  Database setup (Supabase / PostgreSQL)
-- Run this ONCE in Supabase: SQL Editor → New query → paste → Run.
-- Safe to run again: it only creates what is missing.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Business and who may use it
-- ---------------------------------------------------------------------
create table if not exists businesses (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  settings    jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Each Supabase login (owner account, device account) belongs to a business.
create table if not exists members (
  user_id     uuid primary key,
  business_id uuid not null references businesses(id),
  role        text not null check (role in ('owner','device')),
  email       text,
  created_at  timestamptz not null default now()
);

create or replace function my_business() returns uuid
language sql stable security definer set search_path = public as $$
  select business_id from members where user_id = auth.uid()
$$;

create or replace function my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from members where user_id = auth.uid()
$$;

-- ---------------------------------------------------------------------
-- Every business table has the same base columns so the app can sync
-- them the same way: id made on the device (works offline), business,
-- server-set updated_at (the sync cursor), soft delete, who and where.
-- ---------------------------------------------------------------------
create or replace function make_table(t text, cols text) returns void
language plpgsql as $$
begin
  execute format($f$
    create table if not exists %I (
      id          uuid primary key,
      business_id uuid not null references businesses(id) default my_business(),
      created_at  timestamptz not null default now(),
      updated_at  timestamptz not null default now(),
      deleted     boolean not null default false,
      created_by  text,
      device      text,
      %s
    )$f$, t, cols);
  execute format('create index if not exists %I on %I (business_id, updated_at)', t||'_sync', t);
end $$;

-- People
select make_table('staff',          $$name text not null, role text not null check (role in ('owner','manager','cashier','server','kitchen','bar')), pin_hash text, pin_salt text, shift_start text, phone text, active boolean not null default true$$);
select make_table('devices',        $$name text not null, code text not null, last_seen timestamptz$$);
select make_table('customers',      $$name text not null, phone text, email text, org text, address text, notes text, credit_limit numeric, points numeric not null default 0$$);
select make_table('suppliers',      $$name text not null, phone text, email text, notes text$$);

-- Menu and floor
select make_table('categories',     $$name text not null, area text not null default 'Food', sort int not null default 0$$);
select make_table('menu_items',     $$name text not null, category_id uuid, area text not null default 'Food', station text not null default 'kitchen' check (station in ('kitchen','bar','none')), price numeric not null default 0, currency text not null default 'USD' check (currency in ('USD','LRD')), options jsonb not null default '[]'::jsonb, active boolean not null default true, sort int not null default 0, stock_item_id uuid, stock_per_sale numeric not null default 1, image text$$);
select make_table('floor_tables',   $$name text not null, area text not null default 'Restaurant', seats int not null default 4, x numeric not null default 0, y numeric not null default 0, w numeric not null default 10, h numeric not null default 10, shape text not null default 'square'$$);

-- Sales
select make_table('orders',         $$number text not null, status text not null default 'open' check (status in ('open','paid','void','invoiced')), table_id uuid, table_label text, customer_id uuid, server_id uuid, server_name text, place text, guests int, discount_pct numeric not null default 0, service_pct numeric not null default 0, tax_pct numeric not null default 0, rate numeric not null, total_usd numeric not null default 0, total_lrd numeric not null default 0, opened_at timestamptz not null default now(), closed_at timestamptz, note text, void_reason text, void_by text, old boolean not null default false$$);
select make_table('order_items',    $$order_id uuid not null, item_id uuid, name text not null, qty numeric not null default 1, price numeric not null, currency text not null, area text, station text, options jsonb not null default '[]'::jsonb, note text, sent_qty numeric not null default 0, void boolean not null default false$$);
select make_table('payments',       $$order_id uuid, document_id uuid, method text not null, currency text not null check (currency in ('USD','LRD')), amount numeric not null, tendered numeric, change numeric, ref text, rate numeric not null, received_by text, received_at timestamptz not null default now(), receipt_no text, void boolean not null default false, void_reason text, old boolean not null default false$$);
select make_table('kitchen_tickets',$$order_id uuid, number text not null, station text not null, table_label text, server_name text, items jsonb not null, note text, status text not null default 'new' check (status in ('new','cooking','ready','served')), times jsonb not null default '{}'::jsonb$$);
select make_table('reservations',   $$customer_id uuid, name text not null, phone text, at timestamptz not null, guests int, table_id uuid, notes text, status text not null default 'booked' check (status in ('booked','arrived','no_show','cancelled'))$$);

-- Guesthouse
select make_table('rooms',          $$name text not null, type text not null default 'Fan', notes text, active boolean not null default true$$);
select make_table('stays',          $$room_id uuid not null, guest_name text not null, phone text, customer_id uuid, mode text not null default 'day', qty numeric not null default 1, check_in timestamptz not null, check_out_due timestamptz not null, checked_out_at timestamptz, order_id uuid$$);

-- Catering, quotations, proforma invoices, invoices
select make_table('documents',      $$type text not null check (type in ('quote','proforma','invoice')), number text not null, doc_date date not null, due_date date, valid_until date, currency text not null default 'USD', customer_id uuid, customer jsonb not null default '{}'::jsonb, event jsonb not null default '{}'::jsonb, lines jsonb not null default '[]'::jsonb, discount_pct numeric not null default 0, service_pct numeric not null default 0, tax_pct numeric not null default 0, deposit_pct numeric not null default 0, notes text, terms text, status text not null default 'Draft', from_number text, from_order_id uuid, old boolean not null default false$$);

-- Money control
select make_table('expenses',       $$day date not null, description text not null, amount numeric not null, currency text not null, taken_by text, given_by text$$);
select make_table('cash_counts',    $$day date not null, float_usd numeric, float_lrd numeric, counted_usd numeric, counted_lrd numeric, counted_by text$$);
select make_table('rates',          $$day date not null, rate numeric not null$$);

-- Stock
select make_table('stock_items',    $$name text not null, unit text not null default 'piece', reorder_level numeric not null default 0, cost numeric, cost_currency text default 'USD', supplier_id uuid, active boolean not null default true$$);
select make_table('stock_moves',    $$stock_item_id uuid not null, kind text not null check (kind in ('purchase','sale','waste','adjust','count','return')), qty numeric not null, cost numeric, ref text, by_name text, at timestamptz not null default now()$$);

-- People records that must never be changed later
select make_table('attendance',     $$staff_id uuid not null, staff_name text not null, clock_in timestamptz not null, clock_out timestamptz, in_by text, out_by text$$);
select make_table('activity_log',   $$at timestamptz not null default now(), staff_name text, action text not null, detail text$$);

create unique index if not exists cash_counts_day on cash_counts (business_id, day) where not deleted;
create unique index if not exists rates_day on rates (business_id, day) where not deleted;
create index if not exists order_items_order on order_items (order_id);
create index if not exists payments_order on payments (order_id);
create index if not exists stock_moves_item on stock_moves (stock_item_id);

-- ---------------------------------------------------------------------
-- updated_at is always the SERVER time of the last change.
-- Devices ask "what changed since my last sync?" using it.
-- ---------------------------------------------------------------------
create or replace function touch() returns trigger language plpgsql as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end $$;

-- Records that are history: once written, only "void"/"deleted" style
-- flags and clock-out may change; amounts and times stay as they were.
create or replace function protect_history() returns trigger language plpgsql as $$
begin
  if tg_table_name = 'activity_log' then
    raise exception 'The activity log cannot be changed';
  elsif tg_table_name = 'payments' then
    if new.amount <> old.amount or new.currency <> old.currency or new.method <> old.method or new.received_at <> old.received_at then
      raise exception 'A payment cannot be changed. Void it and record it again.';
    end if;
  elsif tg_table_name = 'stock_moves' then
    if new.qty <> old.qty or new.kind <> old.kind or new.stock_item_id <> old.stock_item_id then
      raise exception 'A stock movement cannot be changed. Add a correction instead.';
    end if;
  elsif tg_table_name = 'attendance' then
    if new.clock_in <> old.clock_in or (old.clock_out is not null and new.clock_out is distinct from old.clock_out) then
      raise exception 'A clock-in record cannot be changed once closed';
    end if;
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['businesses','staff','devices','customers','suppliers','categories','menu_items','floor_tables',
    'orders','order_items','payments','kitchen_tickets','reservations','rooms','stays','documents','expenses','cash_counts',
    'rates','stock_items','stock_moves','attendance','activity_log'] loop
    execute format('drop trigger if exists %I on %I', t||'_touch', t);
    execute format('create trigger %I before insert or update on %I for each row execute function touch()', t||'_touch', t);
  end loop;
  foreach t in array array['activity_log','payments','stock_moves','attendance'] loop
    execute format('drop trigger if exists %I on %I', t||'_history', t);
    execute format('create trigger %I before update on %I for each row execute function protect_history()', t||'_history', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Security: a login only sees and changes its own business.
-- Nobody can hard-delete anything (records are marked deleted instead).
-- Only the owner account can change the business settings.
-- ---------------------------------------------------------------------
alter table businesses enable row level security;
alter table members enable row level security;

drop policy if exists biz_read on businesses;
create policy biz_read on businesses for select using (id = my_business());
drop policy if exists biz_owner_update on businesses;
create policy biz_owner_update on businesses for update using (id = my_business() and my_role() = 'owner');
drop policy if exists members_read on members;
create policy members_read on members for select using (business_id = my_business());

do $$
declare t text;
begin
  foreach t in array array['staff','devices','customers','suppliers','categories','menu_items','floor_tables',
    'orders','order_items','payments','kitchen_tickets','reservations','rooms','stays','documents','expenses','cash_counts',
    'rates','stock_items','stock_moves','attendance','activity_log'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists %I on %I', t||'_read', t);
    execute format('create policy %I on %I for select using (business_id = my_business())', t||'_read', t);
    execute format('drop policy if exists %I on %I', t||'_add', t);
    execute format('create policy %I on %I for insert with check (business_id = my_business())', t||'_add', t);
    execute format('drop policy if exists %I on %I', t||'_change', t);
    execute format('create policy %I on %I for update using (business_id = my_business()) with check (business_id = my_business())', t||'_change', t);
  end loop;
end $$;

grant usage on schema public to authenticated;
grant select, insert, update on all tables in schema public to authenticated;
revoke delete on all tables in schema public from authenticated, anon;
revoke all on all tables in schema public from anon;

-- ---------------------------------------------------------------------
-- Setup helpers the app calls
-- ---------------------------------------------------------------------

-- First time only: the owner account creates the business.
create or replace function setup_business(business_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare b uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if exists (select 1 from members where user_id = auth.uid()) then
    return (select business_id from members where user_id = auth.uid());
  end if;
  if exists (select 1 from businesses) then
    raise exception 'This database already has a business. Ask the owner to add this account as a device.';
  end if;
  insert into businesses (name) values (business_name) returning id into b;
  insert into members (user_id, business_id, role, email)
    values (auth.uid(), b, 'owner', (select email from auth.users where id = auth.uid()));
  return b;
end $$;

-- The owner adds the shared device account (created in Supabase → Authentication → Add user).
drop function if exists add_device_account(text);
create or replace function add_device_account(device_email text) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid;
begin
  if my_role() is distinct from 'owner' then raise exception 'Only the owner can add a device account'; end if;
  select id into u from auth.users where lower(email) = lower(device_email);
  if u is null then raise exception 'No login with that email. Create it first in Supabase → Authentication → Add user.'; end if;
  insert into members (user_id, business_id, role, email) values (u, my_business(), 'device', device_email)
    on conflict (user_id) do update set business_id = excluded.business_id, role = 'device';
end $$;

-- The owner can switch off a lost or stolen device account at once.
create or replace function remove_device_account(device_email text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if my_role() is distinct from 'owner' then raise exception 'Only the owner can remove a device account'; end if;
  delete from members where lower(email) = lower(device_email) and role = 'device' and business_id = my_business();
end $$;

grant execute on function setup_business(text), add_device_account(text), remove_device_account(text), my_business(), my_role() to authenticated;

-- Live updates to other devices (kitchen screen, owner's phone)
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['orders','order_items','payments','kitchen_tickets','stays','attendance','activity_log','expenses','cash_counts'] loop
      if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and tablename=t) then
        execute format('alter publication supabase_realtime add table %I', t);
      end if;
    end loop;
  end if;
end $$;

drop function if exists make_table(text, text);

-- Added 30 Nov 2026: staff ID numbers and photos for ID cards; automatic ids for rows added by SQL.
alter table staff add column if not exists staff_no text, add column if not exists photo text;
alter table categories alter column id set default gen_random_uuid();
alter table menu_items alter column id set default gen_random_uuid();
alter table floor_tables alter column id set default gen_random_uuid();
alter table cash_counts add column if not exists closed_at timestamptz, add column if not exists closed_by text, add column if not exists note text;

-- ===================== parts/02-events.sql =====================
-- LaaLa · part 2: events and catering
-- Run once in Supabase → SQL Editor → New query → paste all → Run. Safe to run again.

-- Who issued a quotation / invoice: 'main' = the business itself, 'events' = its events brand
alter table documents add column if not exists brand text not null default 'main';

-- Staff: which business they work for, event staff roles, and their pay rate
alter table staff add column if not exists unit text not null default 'main',
                  add column if not exists pay_rate numeric,
                  add column if not exists pay_unit text,
                  add column if not exists skills text;
alter table staff drop constraint if exists staff_role_check;
alter table staff add constraint staff_role_check
  check (role in ('owner','manager','cashier','server','kitchen','bar','event_lead','event'));

-- Events (optional events and catering part): date, venue, guests, menu, tasks, staff on the event and their pay, costs
create table if not exists events (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) default my_business(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted     boolean not null default false,
  created_by  text,
  device      text,
  name text not null, brand text not null default 'events', customer_id uuid,
  client jsonb not null default '{}'::jsonb, document_id uuid, date date, start_time text, end_time text, venue text,
  guests int, status text not null default 'Enquiry', menu text, notes text,
  tasks jsonb not null default '[]'::jsonb, staff jsonb not null default '[]'::jsonb, costs jsonb not null default '[]'::jsonb
);
create index if not exists events_sync on events (business_id, updated_at);
alter table events alter column id set default gen_random_uuid();
drop trigger if exists events_touch on events;
create trigger events_touch before insert or update on events for each row execute function touch();
alter table events enable row level security;
drop policy if exists events_read on events;
create policy events_read on events for select using (business_id = my_business());
drop policy if exists events_add on events;
create policy events_add on events for insert with check (business_id = my_business());
drop policy if exists events_change on events;
create policy events_change on events for update using (business_id = my_business()) with check (business_id = my_business());
grant select, insert, update on events to authenticated;
revoke delete on events from authenticated, anon;
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'events') then
    alter publication supabase_realtime add table events;
  end if;
end $$;

select 'Update 2 done' as result,
  (select count(*) from information_schema.columns where table_name = 'documents' and column_name = 'brand') as documents_brand,
  (select count(*) from information_schema.columns where table_name = 'staff' and column_name in ('unit','pay_rate','pay_unit','skills')) as staff_fields,
  (select count(*) from information_schema.tables where table_name = 'events') as events_table;

-- ===================== parts/03-rewards-club.sql =====================
-- LaaLa · update 3 (Dec 2026): Rewards Club (customer retention)
-- Run once in Supabase → SQL Editor → New query → paste all → Run. Safe to run again.

-- Club details on customers
alter table customers add column if not exists birthday date,
                      add column if not exists club boolean not null default false,
                      add column if not exists joined_at timestamptz,
                      add column if not exists code text,
                      add column if not exists referred_by uuid,
                      add column if not exists consent boolean not null default false,
                      add column if not exists source text;

-- Tables: rewards (vouchers), messages sent (so nobody gets the same message twice), feedback, promotions
do $$
declare t text;
begin
  foreach t in array array['rewards','club_messages','feedback','promos'] loop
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

alter table rewards add column if not exists customer_id uuid,
                    add column if not exists code text,
                    add column if not exists kind text,            -- welcome · birthday · friend · promo · custom
                    add column if not exists title text,
                    add column if not exists offer text,           -- free_item (up to value US$) · percent · amount
                    add column if not exists value numeric,
                    add column if not exists valid_from date,
                    add column if not exists valid_until date,
                    add column if not exists status text not null default 'active',
                    add column if not exists used_at timestamptz,
                    add column if not exists used_by text,
                    add column if not exists order_id uuid,
                    add column if not exists source_id uuid;
create unique index if not exists rewards_code on rewards (business_id, code);
alter table club_messages add column if not exists customer_id uuid, add column if not exists kind text,
                          add column if not exists key text, add column if not exists channel text, add column if not exists sent_by text;
alter table feedback add column if not exists customer_id uuid, add column if not exists stars int,
                     add column if not exists comment text, add column if not exists source text, add column if not exists handled boolean not null default false;
alter table promos add column if not exists title text, add column if not exists message text, add column if not exists audience text,
                   add column if not exists reward jsonb, add column if not exists starts date, add column if not exists ends date,
                   add column if not exists time_from text, add column if not exists time_to text, add column if not exists sent int not null default 0;

-- Short codes without look-alike letters (no 0/O, 1/I/L)
create or replace function club_code(len int default 6) returns text language sql volatile as $$
  select string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + floor(random() * 31)::int, 1), '') from generate_series(1, len)
$$;

-- ---------- public functions for the sign-up and feedback pages (no login) ----------
create or replace function club_info(b uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('name', name, 'enabled', coalesce((settings->'club'->>'enabled')::boolean, false),
    'welcome', coalesce(settings->'club'->>'welcome_title', 'Welcome gift'), 'days', coalesce((settings->'club'->>'valid_days')::int, 14),
    'birthday', coalesce(settings->'club'->>'birthday_title', 'Free dessert on your birthday'), 'friend', coalesce((settings->'club'->>'friend_pct')::numeric, 15),
    'wa', coalesce(settings->'club'->>'wa', ''), 'review', coalesce(settings->'club'->>'review_url', ''),
    'address', coalesce(settings->>'address', ''), 'phone', coalesce(settings->>'phone', ''),
    'logo', coalesce(settings->>'logo', ''), 'color', coalesce(settings->>'color', ''))
  from businesses where id = b
$$;

create or replace function club_join(b uuid, p_name text, p_phone text, p_email text default null, p_birthday date default null,
                                     p_ref text default null, p_consent boolean default true)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare st jsonb; c customers; r rewards; digits text; refc uuid; days int; v_code text; is_new boolean := false;
begin
  select settings into st from businesses where id = b;
  if st is null or coalesce((st->'club'->>'enabled')::boolean, false) = false then raise exception 'The rewards club is not open right now'; end if;
  p_name := left(trim(coalesce(p_name, '')), 60); p_email := nullif(left(lower(trim(coalesce(p_email, ''))), 80), '');
  digits := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  if length(p_name) < 2 then raise exception 'Please type your name'; end if;
  if length(digits) < 7 or length(digits) > 15 then raise exception 'Please type a valid phone number'; end if;
  if p_birthday is not null and (p_birthday > current_date or p_birthday < current_date - interval '110 years') then p_birthday := null; end if;
  select * into c from customers x where x.business_id = b and not x.deleted and right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 8) = right(digits, 8) limit 1;
  if p_ref is not null then select x.id into refc from customers x where x.business_id = b and x.code = upper(p_ref) limit 1; end if;
  if c.id is null then
    is_new := true;
    loop v_code := club_code(6); exit when not exists (select 1 from customers x where x.business_id = b and x.code = v_code); end loop;
    insert into customers (id, business_id, name, phone, email, birthday, club, joined_at, code, referred_by, consent, source, created_by)
      values (gen_random_uuid(), b, p_name, left(trim(p_phone), 20), p_email, p_birthday, true, now(), v_code, case when refc is not null then refc end, coalesce(p_consent, true),
              case when refc is not null then 'friend' else 'qr' end, 'Rewards Club sign-up')
      returning * into c;
  else
    if not c.club then is_new := true; end if;
    update customers set club = true, joined_at = coalesce(joined_at, now()), email = coalesce(email, p_email), birthday = coalesce(birthday, p_birthday),
      code = coalesce(c.code, club_code(6)), consent = coalesce(p_consent, true), referred_by = coalesce(referred_by, case when refc <> c.id then refc end)
      where id = c.id returning * into c;
  end if;
  -- one welcome reward per person
  select * into r from rewards x where x.business_id = b and x.customer_id = c.id and x.kind = 'welcome' and not x.deleted limit 1;
  if r.id is null then
    days := greatest(1, least(90, coalesce((st->'club'->>'valid_days')::int, 14)));
    loop v_code := club_code(6); exit when not exists (select 1 from rewards x where x.business_id = b and x.code = v_code); end loop;
    insert into rewards (id, business_id, customer_id, code, kind, title, offer, value, valid_from, valid_until, status, created_by)
      values (gen_random_uuid(), b, c.id, v_code, 'welcome', coalesce(st->'club'->>'welcome_title', 'Welcome gift'), 'free_item',
              coalesce((st->'club'->>'welcome_value')::numeric, 5), current_date, current_date + days, 'active', 'Rewards Club sign-up')
      returning * into r;
  end if;
  return jsonb_build_object('new', is_new, 'name', c.name, 'member', c.code, 'code', r.code, 'title', r.title, 'status', r.status,
    'valid_until', r.valid_until, 'business', (select name from businesses where id = b));
end $$;

create or replace function club_feedback(b uuid, p_member text, p_stars int, p_comment text default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare cid uuid; st jsonb;
begin
  if p_stars is null or p_stars < 1 or p_stars > 5 then raise exception 'Please choose 1 to 5 stars'; end if;
  select settings into st from businesses where id = b; if st is null then raise exception 'Unknown business'; end if;
  select id into cid from customers where business_id = b and code = upper(coalesce(p_member, '')) limit 1;
  insert into feedback (id, business_id, customer_id, stars, comment, source, created_by) values (gen_random_uuid(), b, cid, p_stars, left(p_comment, 1000), 'link', 'Feedback page');
  return jsonb_build_object('review', case when p_stars >= 4 then coalesce(st->'club'->>'review_url', '') else '' end);
end $$;

revoke all on function club_info(uuid), club_join(uuid, text, text, text, date, text, boolean), club_feedback(uuid, text, int, text) from public;
grant execute on function club_info(uuid), club_join(uuid, text, text, text, date, text, boolean), club_feedback(uuid, text, int, text) to anon, authenticated;

select 'Update 3 done' as result,
  (select count(*) from information_schema.tables where table_name in ('rewards','club_messages','feedback','promos')) as new_tables,
  (select count(*) from information_schema.columns where table_name = 'customers' and column_name in ('birthday','club','joined_at','code','referred_by','consent','source')) as customer_fields;

-- ===================== parts/04-sales-money-staff.sql =====================
-- LaaLa · update 4 (Dec 2026): online ordering & bookings, cashier shifts, recipes, purchases,
-- customer credit accounts, payroll and rota.
-- Run once in Supabase → SQL Editor → New query → paste all → Run. Safe to run again.

-- ---------- menu: photos, descriptions, time specials, recipes ----------
alter table menu_items add column if not exists description text,
                       add column if not exists online boolean not null default true,
                       add column if not exists special jsonb,          -- {price, from:'16:00', to:'19:00', days:[0..6]}
                       add column if not exists recipe jsonb not null default '[]'::jsonb,   -- [{stock_item_id, qty}]
                       add column if not exists cost numeric;
alter table stock_items add column if not exists purchase_unit text, add column if not exists per_purchase numeric;

-- ---------- orders from the QR menu, takeaway and delivery ----------
alter table orders drop constraint if exists orders_status_check;
alter table orders add constraint orders_status_check check (status in ('open','paid','void','invoiced','pending','rejected'));
alter table orders add column if not exists channel text not null default 'pos',
                   add column if not exists contact jsonb,
                   add column if not exists delivery jsonb,
                   add column if not exists online_status text;
alter table reservations drop constraint if exists reservations_status_check;
alter table reservations add constraint reservations_status_check check (status in ('requested','booked','arrived','no_show','cancelled'));

-- ---------- money control ----------
alter table payments add column if not exists shift_id uuid, add column if not exists customer_id uuid;
alter table expenses add column if not exists shift_id uuid;
alter table staff add column if not exists salary numeric, add column if not exists salary_period text;

do $$
declare t text;
begin
  foreach t in array array['shifts','purchases','payroll','staff_money','rota'] loop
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
-- cashier shift: opened with a float, closed with a count
alter table shifts add column if not exists staff_id uuid, add column if not exists staff_name text, add column if not exists opened_at timestamptz,
  add column if not exists closed_at timestamptz, add column if not exists float_usd numeric, add column if not exists float_lrd numeric,
  add column if not exists counted_usd numeric, add column if not exists counted_lrd numeric, add column if not exists expected_usd numeric,
  add column if not exists expected_lrd numeric, add column if not exists note text, add column if not exists handed_to text;
-- purchases from suppliers (lines and payments kept inside)
alter table purchases add column if not exists supplier_id uuid, add column if not exists supplier_name text, add column if not exists number text,
  add column if not exists date date, add column if not exists status text not null default 'ordered', add column if not exists currency text not null default 'USD',
  add column if not exists lines jsonb not null default '[]'::jsonb, add column if not exists payments jsonb not null default '[]'::jsonb,
  add column if not exists total numeric not null default 0, add column if not exists due_date date, add column if not exists notes text, add column if not exists received_at timestamptz;
-- payroll: one row per person per pay period
alter table payroll add column if not exists period text, add column if not exists staff_id uuid, add column if not exists staff_name text,
  add column if not exists days numeric, add column if not exists hours numeric, add column if not exists late_mins numeric,
  add column if not exists base numeric, add column if not exists bonus numeric, add column if not exists advances numeric, add column if not exists deductions numeric,
  add column if not exists net numeric, add column if not exists currency text not null default 'USD', add column if not exists status text not null default 'draft',
  add column if not exists paid_at timestamptz, add column if not exists method text, add column if not exists note text;
-- advances, bonuses and deductions during the month
alter table staff_money add column if not exists staff_id uuid, add column if not exists staff_name text, add column if not exists kind text,
  add column if not exists amount numeric, add column if not exists currency text not null default 'USD', add column if not exists day date,
  add column if not exists reason text, add column if not exists period text, add column if not exists from_drawer boolean not null default false;
-- weekly rota
alter table rota add column if not exists staff_id uuid, add column if not exists staff_name text, add column if not exists day date,
  add column if not exists start_time text, add column if not exists end_time text, add column if not exists job text, add column if not exists note text;

-- ---------- public functions for the QR menu / order page and the booking page (no login) ----------
create or replace function public_menu(b uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'name', bz.name, 'online', coalesce(bz.settings->'online', '{}'::jsonb), 'rate', coalesce((select rate from rates where business_id = b and not deleted order by day desc limit 1), (bz.settings->>'rate')::numeric, 160),
    'address', coalesce(bz.settings->>'address', ''), 'phone', coalesce(bz.settings->>'phone', ''), 'om', coalesce(bz.settings->>'om', ''), 'momo', coalesce(bz.settings->>'momo', ''),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'area', area) order by sort) from categories where business_id = b and not deleted and area <> 'Rooms'), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'category_id', category_id, 'area', area, 'price', price, 'currency', currency,
        'image', image, 'description', description, 'special', special) order by sort)
      from menu_items where business_id = b and not deleted and active and online and area <> 'Rooms'), '[]'::jsonb),
    'tables', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'area', area)) from floor_tables where business_id = b and not deleted), '[]'::jsonb))
  from businesses bz where bz.id = b
$$;

create or replace function place_order(b uuid, p_type text, p_table uuid, p_name text, p_phone text, p_address text, p_area text, p_items jsonb, p_note text default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare st jsonb; o uuid := gen_random_uuid(); it jsonb; mi menu_items; v_qty numeric; v_price numeric; v_rate numeric; u numeric := 0; l numeric := 0;
        n int := 0; num text; tlabel text; fee numeric := 0; hm text; dow int; sp jsonb;
begin
  select settings into st from businesses where id = b;
  if st is null or coalesce((st->'online'->>'enabled')::boolean, false) = false then raise exception 'Online ordering is closed right now'; end if;
  if p_type not in ('table','takeaway','delivery') then raise exception 'Choose how you want your order'; end if;
  if p_type = 'delivery' and coalesce((st->'online'->>'delivery')::boolean, false) = false then raise exception 'Delivery is not available right now'; end if;
  if p_type <> 'table' and (length(trim(coalesce(p_name, ''))) < 2 or length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) < 7) then raise exception 'Please type your name and phone number'; end if;
  if p_type = 'delivery' and length(trim(coalesce(p_address, ''))) < 4 then raise exception 'Please type the delivery address'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 40 then raise exception 'Your order is empty'; end if;
  select coalesce((select rate from rates where business_id = b and not deleted order by day desc limit 1), (st->>'rate')::numeric, 160) into v_rate;
  if p_type = 'table' then select name into tlabel from floor_tables where id = p_table and business_id = b and not deleted; if tlabel is null then raise exception 'Unknown table. Please scan the code on your table again.'; end if;
  else tlabel := initcap(p_type) || ' · ' || left(trim(p_name), 40); end if;
  hm := to_char(now() at time zone 'Africa/Monrovia', 'HH24:MI'); dow := extract(dow from now() at time zone 'Africa/Monrovia');
  select count(*) + 1 into n from orders where business_id = b and channel <> 'pos' and opened_at > now() - interval '1 day';
  num := 'W-' || to_char(now() at time zone 'Africa/Monrovia', 'DDMM') || '-' || lpad(n::text, 2, '0');
  insert into orders (id, business_id, number, status, table_id, table_label, place, rate, opened_at, channel, contact, delivery, online_status, note, created_by)
    values (o, b, num, 'pending', case when p_type = 'table' then p_table end, tlabel, case when p_type = 'table' then (select area from floor_tables where id = p_table) else 'Restaurant' end,
            v_rate, now(), case when p_type = 'table' then 'qr' else 'online' end,
            jsonb_build_object('name', left(trim(coalesce(p_name, '')), 60), 'phone', left(trim(coalesce(p_phone, '')), 20), 'type', p_type),
            case when p_type = 'delivery' then jsonb_build_object('address', left(trim(p_address), 200), 'area', left(trim(coalesce(p_area, '')), 60)) end,
            'new', left(p_note, 300), 'Online order');
  for it in select * from jsonb_array_elements(p_items) loop
    select * into mi from menu_items where id = (it->>'id')::uuid and business_id = b and not deleted and active and online;
    if mi.id is null then continue; end if;
    v_qty := greatest(1, least(50, coalesce((it->>'qty')::numeric, 1)));
    v_price := mi.price; sp := mi.special;
    if sp is not null and sp->>'price' is not null and hm >= coalesce(sp->>'from', '00:00') and hm <= coalesce(sp->>'to', '23:59')
       and (sp->'days' is null or jsonb_array_length(sp->'days') = 0 or sp->'days' @> to_jsonb(dow)) then v_price := (sp->>'price')::numeric; end if;
    insert into order_items (id, business_id, order_id, item_id, name, qty, price, currency, area, station, options, note, sent_qty, created_by)
      values (gen_random_uuid(), b, o, mi.id, mi.name, v_qty, v_price, mi.currency, mi.area, mi.station, '[]'::jsonb, left(it->>'note', 120), 0, 'Online order');
    if mi.currency = 'LRD' then l := l + v_qty * v_price; else u := u + v_qty * v_price; end if;
  end loop;
  if u + l = 0 then raise exception 'Your order is empty'; end if;
  if p_type = 'delivery' then
    select coalesce((a->>'fee')::numeric, 0) into fee from jsonb_array_elements(coalesce(st->'online'->'areas', '[]'::jsonb)) a where a->>'name' = p_area limit 1;
    if coalesce(fee, 0) > 0 then
      insert into order_items (id, business_id, order_id, name, qty, price, currency, area, station, options, sent_qty, created_by)
        values (gen_random_uuid(), b, o, 'Delivery · ' || coalesce(p_area, ''), 1, fee, 'USD', 'Food', 'none', '[]'::jsonb, 1, 'Online order');
      u := u + fee;
    end if;
  end if;
  update orders set total_usd = round(u + l / v_rate, 2), total_lrd = round((u + l / v_rate) * v_rate) where id = o;
  return jsonb_build_object('id', o, 'number', num, 'total_usd', round(u + l / v_rate, 2), 'total_lrd', round((u + l / v_rate) * v_rate), 'table', tlabel);
end $$;

create or replace function order_status(b uuid, o uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('number', number, 'status', status, 'online_status', online_status, 'total_usd', total_usd, 'total_lrd', total_lrd,
    'kitchen', coalesce((select jsonb_agg(status) from kitchen_tickets where order_id = o and not deleted), '[]'::jsonb))
  from orders where id = o and business_id = b
$$;

create or replace function book_table(b uuid, p_name text, p_phone text, p_at timestamptz, p_guests int, p_note text default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare st jsonb; r uuid := gen_random_uuid();
begin
  select settings into st from businesses where id = b;
  if st is null or coalesce((st->'online'->>'bookings')::boolean, false) = false then raise exception 'Online booking is closed right now. Please call us.'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 or length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) < 7 then raise exception 'Please type your name and phone number'; end if;
  if p_at is null or p_at < now() or p_at > now() + interval '90 days' then raise exception 'Please choose a date and time in the next 3 months'; end if;
  insert into reservations (id, business_id, name, phone, at, guests, notes, status, created_by)
    values (r, b, left(trim(p_name), 60), left(trim(p_phone), 20), p_at, greatest(1, least(200, coalesce(p_guests, 2))), left(p_note, 300), 'requested', 'Online booking');
  return jsonb_build_object('id', r, 'name', (select name from businesses where id = b));
end $$;

revoke all on function public_menu(uuid), place_order(uuid, text, uuid, text, text, text, text, jsonb, text), order_status(uuid, uuid),
  book_table(uuid, text, text, timestamptz, int, text) from public;
grant execute on function public_menu(uuid), place_order(uuid, text, uuid, text, text, text, text, jsonb, text), order_status(uuid, uuid),
  book_table(uuid, text, text, timestamptz, int, text) to anon, authenticated;

select 'Update 4 done' as result,
  (select count(*) from information_schema.tables where table_name in ('shifts','purchases','payroll','staff_money','rota')) as new_tables,
  (select count(*) from pg_proc where proname in ('public_menu','place_order','order_status','book_table')) as public_functions;

-- ===================== parts/05-room-photos.sql =====================
-- LaaLa · update 5 (Dec 2026): room photos and descriptions. Safe to run again.
alter table rooms add column if not exists photos jsonb not null default '[]'::jsonb,
                  add column if not exists description text;
select 'Update 5 done' as result;

-- ===================== parts/06-protect-orders.sql =====================
-- LaaLa · update 6 (Dec 2026): protection against fake online orders, order numbers that
-- never repeat, and menu photos that load only when a guest scrolls to them. Safe to run again.

alter table customers add column if not exists blocked boolean not null default false;

create or replace function public_menu(b uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'name', bz.name, 'logo', coalesce(bz.settings->>'logo', ''), 'color', coalesce(bz.settings->>'color', ''), 'online', coalesce(bz.settings->'online', '{}'::jsonb), 'rate', coalesce((select rate from rates where business_id = b and not deleted order by day desc limit 1), (bz.settings->>'rate')::numeric, 160),
    'address', coalesce(bz.settings->>'address', ''), 'phone', coalesce(bz.settings->>'phone', ''), 'om', coalesce(bz.settings->>'om', ''), 'momo', coalesce(bz.settings->>'momo', ''),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'area', area) order by sort) from categories where business_id = b and not deleted and area <> 'Rooms'), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'category_id', category_id, 'area', area, 'price', price, 'currency', currency,
        'has_image', image is not null and image <> '', 'description', description, 'special', special) order by sort)
      from menu_items where business_id = b and not deleted and active and online and area <> 'Rooms'), '[]'::jsonb),
    'tables', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'area', area)) from floor_tables where business_id = b and not deleted), '[]'::jsonb))
  from businesses bz where bz.id = b
$$;

create or replace function place_order(b uuid, p_type text, p_table uuid, p_name text, p_phone text, p_address text, p_area text, p_items jsonb, p_note text default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare st jsonb; o uuid := gen_random_uuid(); it jsonb; mi menu_items; v_qty numeric; v_price numeric; v_rate numeric; u numeric := 0; l numeric := 0;
        n int := 0; num text; tlabel text; fee numeric := 0; hm text; dow int; sp jsonb; ph text; today date;
begin
  select settings into st from businesses where id = b;
  if st is null or coalesce((st->'online'->>'enabled')::boolean, false) = false then raise exception 'Online ordering is closed right now'; end if;
  if p_type not in ('table','takeaway','delivery') then raise exception 'Choose how you want your order'; end if;
  if p_type = 'delivery' and coalesce((st->'online'->>'delivery')::boolean, false) = false then raise exception 'Delivery is not available right now'; end if;
  if p_type <> 'table' and (length(trim(coalesce(p_name, ''))) < 2 or length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) < 7) then raise exception 'Please type your name and phone number'; end if;
  if p_type = 'delivery' and length(trim(coalesce(p_address, ''))) < 4 then raise exception 'Please type the delivery address'; end if;
  -- protection against fake orders: blocked numbers, too many waiting orders from one phone, one table, or overall
  ph := right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 8);
  if length(ph) >= 7 and exists (select 1 from customers where business_id = b and not deleted and coalesce(blocked, false)
      and right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 8) = ph) then
    raise exception 'Sorry, we cannot take orders from this number. Please call us.'; end if;
  if length(ph) >= 7 and (select count(*) from orders where business_id = b and status = 'pending' and created_at > now() - interval '30 minutes'
      and right(regexp_replace(coalesce(contact->>'phone', ''), '\D', '', 'g'), 8) = ph) >= 2 then
    raise exception 'You already have orders waiting. Please wait for us to confirm them.'; end if;
  if p_type = 'table' and (select count(*) from orders where business_id = b and status = 'pending' and table_id = p_table and created_at > now() - interval '15 minutes') >= 3 then
    raise exception 'This table already has orders waiting. Please ask a server.'; end if;
  if (select count(*) from orders where business_id = b and status = 'pending' and channel <> 'pos' and created_at > now() - interval '10 minutes') >= 25 then
    raise exception 'We are very busy right now. Please try again in a few minutes or call us.'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 40 then raise exception 'Your order is empty'; end if;
  select coalesce((select rate from rates where business_id = b and not deleted order by day desc limit 1), (st->>'rate')::numeric, 160) into v_rate;
  if p_type = 'table' then select name into tlabel from floor_tables where id = p_table and business_id = b and not deleted; if tlabel is null then raise exception 'Unknown table. Please scan the code on your table again.'; end if;
  else tlabel := initcap(p_type) || ' · ' || left(trim(p_name), 40); end if;
  hm := to_char(now() at time zone 'Africa/Monrovia', 'HH24:MI'); dow := extract(dow from now() at time zone 'Africa/Monrovia');
  -- order numbers count from 1 each day (Monrovia time) and never repeat
  today := (now() at time zone 'Africa/Monrovia')::date;
  select count(*) + 1 into n from orders where business_id = b and channel <> 'pos' and (opened_at at time zone 'Africa/Monrovia')::date = today;
  loop
    num := 'W-' || to_char(today, 'DDMM') || '-' || lpad(n::text, 2, '0');
    exit when not exists (select 1 from orders where business_id = b and number = num);
    n := n + 1;
  end loop;
  insert into orders (id, business_id, number, status, table_id, table_label, place, rate, opened_at, channel, contact, delivery, online_status, note, created_by)
    values (o, b, num, 'pending', case when p_type = 'table' then p_table end, tlabel, case when p_type = 'table' then (select area from floor_tables where id = p_table) else 'Restaurant' end,
            v_rate, now(), case when p_type = 'table' then 'qr' else 'online' end,
            jsonb_build_object('name', left(trim(coalesce(p_name, '')), 60), 'phone', left(trim(coalesce(p_phone, '')), 20), 'type', p_type),
            case when p_type = 'delivery' then jsonb_build_object('address', left(trim(p_address), 200), 'area', left(trim(coalesce(p_area, '')), 60)) end,
            'new', left(p_note, 300), 'Online order');
  for it in select * from jsonb_array_elements(p_items) loop
    select * into mi from menu_items where id = (it->>'id')::uuid and business_id = b and not deleted and active and online;
    if mi.id is null then continue; end if;
    v_qty := greatest(1, least(50, coalesce((it->>'qty')::numeric, 1)));
    v_price := mi.price; sp := mi.special;
    if sp is not null and sp->>'price' is not null and hm >= coalesce(sp->>'from', '00:00') and hm <= coalesce(sp->>'to', '23:59')
       and (sp->'days' is null or jsonb_array_length(sp->'days') = 0 or sp->'days' @> to_jsonb(dow)) then v_price := (sp->>'price')::numeric; end if;
    insert into order_items (id, business_id, order_id, item_id, name, qty, price, currency, area, station, options, note, sent_qty, created_by)
      values (gen_random_uuid(), b, o, mi.id, mi.name, v_qty, v_price, mi.currency, mi.area, mi.station, '[]'::jsonb, left(it->>'note', 120), 0, 'Online order');
    if mi.currency = 'LRD' then l := l + v_qty * v_price; else u := u + v_qty * v_price; end if;
  end loop;
  if u + l = 0 then raise exception 'Your order is empty'; end if;
  if p_type = 'delivery' then
    select coalesce((a->>'fee')::numeric, 0) into fee from jsonb_array_elements(coalesce(st->'online'->'areas', '[]'::jsonb)) a where a->>'name' = p_area limit 1;
    if coalesce(fee, 0) > 0 then
      insert into order_items (id, business_id, order_id, name, qty, price, currency, area, station, options, sent_qty, created_by)
        values (gen_random_uuid(), b, o, 'Delivery · ' || coalesce(p_area, ''), 1, fee, 'USD', 'Food', 'none', '[]'::jsonb, 1, 'Online order');
      u := u + fee;
    end if;
  end if;
  update orders set total_usd = round(u + l / v_rate, 2), total_lrd = round((u + l / v_rate) * v_rate) where id = o;
  return jsonb_build_object('id', o, 'number', num, 'total_usd', round(u + l / v_rate, 2), 'total_lrd', round((u + l / v_rate) * v_rate), 'table', tlabel);
end $$;


-- photos for the online menu, fetched a few at a time as the guest scrolls
create or replace function menu_images(b uuid, ids uuid[]) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(id, image), '{}'::jsonb) from (
    select id, image from menu_items where business_id = b and id = any(ids[1:40]) and not deleted and active and online and image is not null) x
$$;
revoke all on function menu_images(uuid, uuid[]) from public;
grant execute on function menu_images(uuid, uuid[]) to anon, authenticated;

select 'Update 6 done' as result;

-- ===================== parts/07-rooms-page.sql =====================
-- LaaLa · update 7 (Dec 2026): "Our rooms" page for guests, with room booking requests. Safe to run again.

alter table reservations add column if not exists kind text not null default 'table',
                         add column if not exists room_type text,
                         add column if not exists nights int;

-- Room types with photos, description, prices (from the Rooms menu) and how many are free now. No room names or guests.
create or replace function public_rooms(b uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'name', bz.name, 'logo', coalesce(bz.settings->>'logo', ''), 'color', coalesce(bz.settings->>'color', ''), 'address', coalesce(bz.settings->>'address', ''), 'phone', coalesce(bz.settings->>'phone', ''),
    'open', coalesce((bz.settings->'online'->>'rooms')::boolean, false), 'note', coalesce(bz.settings->'online'->>'rooms_note', ''),
    'types', coalesce((select jsonb_agg(t order by t->>'type') from (
      select jsonb_build_object(
        'type', r.type,
        'rooms', count(*),
        'free', count(*) filter (where not exists (select 1 from stays s where s.room_id = r.id and not s.deleted and s.checked_out_at is null)),
        'description', (array_agg(r.description order by r.name) filter (where coalesce(r.description, '') <> ''))[1],
        'cover', (select p from rooms r2, jsonb_array_elements(coalesce(r2.photos, '[]'::jsonb)) p
                    where r2.business_id = b and r2.type = r.type and not r2.deleted and r2.active order by r2.name limit 1),
        'photo_count', (select count(*) from rooms r2, jsonb_array_elements(coalesce(r2.photos, '[]'::jsonb)) p
                    where r2.business_id = b and r2.type = r.type and not r2.deleted and r2.active),
        'prices', coalesce((select jsonb_agg(jsonb_build_object('name', m.name, 'price', m.price, 'currency', m.currency) order by m.price)
                    from menu_items m where m.business_id = b and not m.deleted and m.active and m.area = 'Rooms'
                    and lower(m.name) like lower(case r.type when 'Fan' then 'Fan room' when 'AC' then 'AC room' when 'Suite' then 'AC suite' else r.type end) || '%'), '[]'::jsonb)
      ) t from rooms r where r.business_id = b and not r.deleted and r.active group by r.type) q), '[]'::jsonb))
  from businesses bz where bz.id = b
$$;

-- All photos of one room type (up to 10), loaded when the guest opens it.
create or replace function room_photos(b uuid, p_type text) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(p), '[]'::jsonb) from (select p from rooms r, jsonb_array_elements(coalesce(r.photos, '[]'::jsonb)) p
    where r.business_id = b and r.type = p_type and not r.deleted and r.active order by r.name limit 10) x
$$;

create or replace function book_room(b uuid, p_name text, p_phone text, p_type text, p_at timestamptz, p_nights int, p_guests int, p_note text default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare st jsonb; r uuid := gen_random_uuid(); ph text;
begin
  select settings into st from businesses where id = b;
  if st is null or coalesce((st->'online'->>'rooms')::boolean, false) = false then raise exception 'Online room booking is closed right now. Please call us.'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 or length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) < 7 then raise exception 'Please type your name and phone number'; end if;
  if not exists (select 1 from rooms where business_id = b and type = p_type and not deleted and active) then raise exception 'Choose a room type'; end if;
  if p_at is null or p_at < now() - interval '1 day' or p_at > now() + interval '180 days' then raise exception 'Please choose a date in the next 6 months'; end if;
  ph := right(regexp_replace(p_phone, '\D', '', 'g'), 8);
  if exists (select 1 from customers where business_id = b and not deleted and coalesce(blocked, false) and right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 8) = ph) then
    raise exception 'Sorry, we cannot take bookings from this number. Please call us.'; end if;
  if (select count(*) from reservations where business_id = b and status = 'requested' and created_at > now() - interval '1 hour'
      and right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 8) = ph) >= 3 then
    raise exception 'You already sent requests. Please wait for us to confirm.'; end if;
  insert into reservations (id, business_id, name, phone, at, guests, notes, status, kind, room_type, nights, created_by)
    values (r, b, left(trim(p_name), 60), left(trim(p_phone), 20), p_at, greatest(1, least(20, coalesce(p_guests, 1))), left(p_note, 300), 'requested', 'room', p_type,
            greatest(1, least(60, coalesce(p_nights, 1))), 'Online booking');
  return jsonb_build_object('id', r);
end $$;

revoke all on function public_rooms(uuid), room_photos(uuid, text), book_room(uuid, text, text, text, timestamptz, int, int, text) from public;
grant execute on function public_rooms(uuid), room_photos(uuid, text), book_room(uuid, text, text, text, timestamptz, int, int, text) to anon, authenticated;

select 'Update 7 done' as result;

-- ===================== parts/08-multi-client.sql =====================
-- LaaLa · part 8: many client businesses in one system.
-- Business types and the parts switched on for each client, the product owner's console,
-- and invitations (a client's owner signs up with the email the product owner entered).
-- Safe to run again.

-- ---------- each client business: its type, parts, plan and licence ----------
alter table businesses
  add column if not exists type          text not null default 'shop',
  add column if not exists modules       jsonb not null default '{}'::jsonb,   -- parts switched on/off for this client only, e.g. {"rooms": true}
  add column if not exists plan          text,                                   -- e.g. Starter, Business, Pro
  add column if not exists billing       text,                                   -- monthly | annual
  add column if not exists licence_until date,                                   -- paid until this day
  add column if not exists status        text not null default 'active',         -- active | suspended
  add column if not exists owner_email   text,
  add column if not exists contact_phone text,
  add column if not exists notes         text;
alter table businesses drop constraint if exists businesses_type_check;
alter table businesses add constraint businesses_type_check check (type in ('restaurant','bar','lodge','hotel','shop','supermarket','pharmacy'));
alter table businesses drop constraint if exists businesses_status_check;
alter table businesses add constraint businesses_status_check check (status in ('active','suspended'));
alter table businesses drop constraint if exists businesses_billing_check;
alter table businesses add constraint businesses_billing_check check (billing is null or billing in ('monthly','annual'));

-- products: barcode for shops, supermarkets and pharmacies
alter table menu_items add column if not exists barcode text;
create index if not exists menu_items_barcode on menu_items (business_id, barcode) where barcode is not null;

-- ---------- the product owner (you) ----------
-- People in this table can add and manage client businesses. They do NOT see the clients' sales or records.
create table if not exists platform_admins (
  user_id    uuid primary key,
  email      text,
  created_at timestamptz not null default now()
);
alter table platform_admins enable row level security;        -- no policies: nobody reads it directly
revoke all on platform_admins from anon, authenticated;

create or replace function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from platform_admins where user_id = auth.uid())
$$;

-- The very first person to call this becomes the product owner. After that it only answers "are you one?".
create or replace function claim_product_owner() returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if exists (select 1 from platform_admins) then return is_admin(); end if;
  insert into platform_admins (user_id, email) values (auth.uid(), (select email from auth.users where id = auth.uid()));
  return true;
end $$;

-- ---------- invitations: which email may join which business ----------
create table if not exists invites (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id),
  email       text not null,
  role        text not null check (role in ('owner','device')),
  created_at  timestamptz not null default now(),
  used_at     timestamptz
);
create unique index if not exists invites_open on invites (business_id, lower(email)) where used_at is null;
alter table invites enable row level security;
drop policy if exists invites_owner_read on invites;
create policy invites_owner_read on invites for select using (business_id = my_business() and my_role() = 'owner');
revoke all on invites from anon;
revoke insert, update, delete on invites from authenticated;
grant select on invites to authenticated;

-- A client's owner can change the business name and settings, but never its type, parts, plan or licence.
create or replace function guard_business() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() and (
       new.type is distinct from old.type or new.modules is distinct from old.modules or new.plan is distinct from old.plan
    or new.billing is distinct from old.billing or new.licence_until is distinct from old.licence_until
    or new.status is distinct from old.status or new.owner_email is distinct from old.owner_email or new.notes is distinct from old.notes) then
    raise exception 'Only % can change the business type, parts, plan or licence', 'the product owner';
  end if;
  return new;
end $$;
drop trigger if exists businesses_guard on businesses;
create trigger businesses_guard before update on businesses for each row execute function guard_business();

-- After signing in: link this login to the business that invited its email. Returns 'owner', 'device' or null.
create or replace function join_business() returns text
language plpgsql security definer set search_path = public as $$
declare me text; inv invites;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if exists (select 1 from members where user_id = auth.uid()) then return my_role(); end if;
  select email into me from auth.users where id = auth.uid();
  select * into inv from invites i where lower(i.email) = lower(me) and i.used_at is null order by i.created_at desc limit 1;
  if inv.id is null then return null; end if;
  insert into members (user_id, business_id, role, email) values (auth.uid(), inv.business_id, inv.role, me);
  update invites set used_at = now() where id = inv.id;
  return inv.role;
end $$;

-- Businesses are now added by the product owner, not by signing up.
create or replace function setup_business(business_name text) returns uuid
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if exists (select 1 from members where user_id = auth.uid()) then return my_business(); end if;
  raise exception 'This email is not linked to a business yet. Ask your supplier to add it.';
end $$;

-- The owner adds a staff devices login. If it does not exist yet, it is invited and joins on its first sign-in.
drop function if exists add_device_account(text);
create or replace function add_device_account(device_email text) returns text
language plpgsql security definer set search_path = public as $$
declare u uuid; other uuid;
begin
  if my_role() is distinct from 'owner' then raise exception 'Only the owner can add a device account'; end if;
  if coalesce(trim(device_email), '') = '' then raise exception 'Enter an email'; end if;
  select id into u from auth.users where lower(email) = lower(trim(device_email));
  if u is not null then
    select business_id into other from members where user_id = u;
    if other is not null and other <> my_business() then raise exception 'That login already belongs to another business'; end if;
    if other is not null then return 'already'; end if;
    insert into members (user_id, business_id, role, email) values (u, my_business(), 'device', trim(device_email));
    return 'added';
  end if;
  insert into invites (business_id, email, role) values (my_business(), trim(device_email), 'device')
    on conflict (business_id, lower(email)) where used_at is null do nothing;
  return 'invited';
end $$;

create or replace function remove_device_account(device_email text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if my_role() is distinct from 'owner' then raise exception 'Only the owner can remove a device account'; end if;
  delete from members where lower(email) = lower(device_email) and role = 'device' and business_id = my_business();
  update invites set used_at = now() where lower(email) = lower(device_email) and business_id = my_business() and used_at is null;
end $$;

-- ---------- the product owner's console ----------
create or replace function admin_check() returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Only the product owner can do this'; end if;
end $$;

-- All clients with their plan and licence. No sales or private records are shown.
create or replace function admin_list_clients() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform admin_check();
  return coalesce((select jsonb_agg(x order by x->>'name') from (
    select jsonb_build_object(
      'id', b.id, 'name', b.name, 'type', b.type, 'modules', b.modules, 'plan', b.plan, 'billing', b.billing,
      'licence_until', b.licence_until, 'status', b.status, 'owner_email', b.owner_email, 'contact_phone', b.contact_phone,
      'notes', b.notes, 'created_at', b.created_at,
      'logins', (select count(*) from members m where m.business_id = b.id),
      'owner_joined', exists (select 1 from members m where m.business_id = b.id and m.role = 'owner'),
      'last_used', (select max(a.at) from activity_log a where a.business_id = b.id)) as x
    from businesses b) s), '[]'::jsonb);
end $$;

create or replace function admin_create_client(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare b uuid; em text := lower(trim(coalesce(p->>'owner_email', '')));
begin
  perform admin_check();
  if coalesce(trim(p->>'name'), '') = '' then raise exception 'Enter the business name'; end if;
  if em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter the owner''s email'; end if;
  if exists (select 1 from members m join auth.users u on u.id = m.user_id where lower(u.email) = em) then
    raise exception 'That email already belongs to a business. Use another email for this owner.';
  end if;
  insert into businesses (name, type, modules, plan, billing, licence_until, status, owner_email, contact_phone, notes)
  values (trim(p->>'name'), coalesce(nullif(p->>'type', ''), 'shop'), coalesce(p->'modules', '{}'::jsonb), nullif(p->>'plan', ''),
          nullif(p->>'billing', ''), nullif(p->>'licence_until', '')::date, 'active', em, nullif(p->>'contact_phone', ''), nullif(p->>'notes', ''))
  returning id into b;
  insert into invites (business_id, email, role) values (b, em, 'owner');
  return b;
end $$;

-- Change a client. Only the keys given are changed.
create or replace function admin_update_client(p_id uuid, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare em text;
begin
  perform admin_check();
  if not exists (select 1 from businesses where id = p_id) then raise exception 'No such client'; end if;
  update businesses set
    name          = case when p ? 'name' and trim(p->>'name') <> '' then trim(p->>'name') else name end,
    type          = case when p ? 'type' then p->>'type' else type end,
    modules       = case when p ? 'modules' then coalesce(p->'modules', '{}'::jsonb) else modules end,
    plan          = case when p ? 'plan' then nullif(p->>'plan', '') else plan end,
    billing       = case when p ? 'billing' then nullif(p->>'billing', '') else billing end,
    licence_until = case when p ? 'licence_until' then nullif(p->>'licence_until', '')::date else licence_until end,
    status        = case when p ? 'status' then p->>'status' else status end,
    contact_phone = case when p ? 'contact_phone' then nullif(p->>'contact_phone', '') else contact_phone end,
    notes         = case when p ? 'notes' then nullif(p->>'notes', '') else notes end
  where id = p_id;
  -- a new owner email: invite it (the old owner login keeps working until removed)
  em := lower(trim(coalesce(p->>'owner_email', '')));
  if em <> '' and em is distinct from (select lower(owner_email) from businesses where id = p_id) then
    update businesses set owner_email = em where id = p_id;
    insert into invites (business_id, email, role) values (p_id, em, 'owner')
      on conflict (business_id, lower(email)) where used_at is null do nothing;
  end if;
end $$;

revoke all on function is_admin(), claim_product_owner(), join_business(), admin_check(), admin_list_clients(),
  admin_create_client(jsonb), admin_update_client(uuid, jsonb), add_device_account(text), remove_device_account(text), setup_business(text) from public, anon;
grant execute on function is_admin(), claim_product_owner(), join_business(), admin_list_clients(),
  admin_create_client(jsonb), admin_update_client(uuid, jsonb), add_device_account(text), remove_device_account(text), setup_business(text) to authenticated;

select 'Part 8 done' as result,
  (select count(*) from information_schema.columns where table_name = 'businesses' and column_name in ('type','modules','licence_until')) as business_fields,
  (select count(*) from pg_proc where proname in ('join_business','admin_create_client','admin_list_clients','admin_update_client','claim_product_owner')) as functions;

-- ===================== parts/09-retail.sql =====================
-- LaaLa · Phase 2 (Dec 2026): shops, pharmacies and clothing stores. Safe to run again.
-- Clothing stores (boutiques) become a business type.
alter table businesses drop constraint if exists businesses_type_check;
alter table businesses add constraint businesses_type_check check (type in ('restaurant','bar','lodge','hotel','shop','supermarket','pharmacy','boutique'));

-- Stock moves can belong to a batch with an expiry date (pharmacy), or to a size and colour (boutique),
-- and remember the sale they came from so a voided sale puts back exactly what it took.
alter table stock_moves add column if not exists batch text,
                        add column if not exists expiry date,
                        add column if not exists variant text,
                        add column if not exists order_id uuid;
create index if not exists stock_moves_item on stock_moves (business_id, stock_item_id);

-- Products: sizes and colours, and "needs a prescription".
alter table menu_items add column if not exists variants jsonb,           -- {"sizes": ["S","M"], "colours": ["Red","Blue"]}
                       add column if not exists rx boolean not null default false,
                       add column if not exists cost numeric;
-- The size and colour sold on a bill line ("Red / M").
alter table order_items add column if not exists variant text;
-- Prescriptions recorded with a pharmacy sale: [{item, doctor, patient, note, photo}].
alter table orders add column if not exists rx jsonb;

-- ===================== parts/10-extras.sql =====================
-- LaaLa · Phase 2 extras (Dec 2026): clothing store and supermarket tools. Safe to run again.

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

-- ===================== parts/11-pharmacy-insurance.sql =====================
-- LaaLa · pharmacy insurance claims (Dec 2026). Safe to run again.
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

-- ===================== parts/12-bar.sql =====================
-- LaaLa · bar tools (Dec 2026). Safe to run again.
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

-- ===================== parts/13-salon.sql =====================
-- LaaLa · salon and barber shop (Dec 2026). Safe to run again.
-- Every business type planned so far (later parts add their own tools).
alter table businesses drop constraint if exists businesses_type_check;
alter table businesses add constraint businesses_type_check check (type in ('restaurant','bar','lodge','hotel','shop','supermarket','pharmacy','boutique',
  'salon','phoneshop','momo','hardware','bakery','water','hall','church'));

-- bookings for each stylist
select add_biz_table('appointments');
alter table appointments add column if not exists customer text, add column if not exists phone text,
  add column if not exists staff_id uuid, add column if not exists staff_name text,
  add column if not exists service_id uuid, add column if not exists service text,
  add column if not exists at timestamptz, add column if not exists mins int not null default 60,
  add column if not exists status text not null default 'booked', add column if not exists note text,
  add column if not exists order_id uuid;
create index if not exists appointments_at on appointments (business_id, at);

-- who did each service, and their commission
alter table order_items add column if not exists staff_id uuid, add column if not exists staff_name text;
alter table staff add column if not exists commission_pct numeric;
alter table payroll add column if not exists commission numeric not null default 0;

-- ===================== parts/14-phoneshop.sql =====================
-- LaaLa · phone shop (Dec 2026). Safe to run again.
-- Phones sold by IMEI (serial number) with warranty, and repair tickets.
alter table menu_items add column if not exists serial boolean not null default false,
                       add column if not exists warranty_days int;
alter table order_items add column if not exists serial text;
select add_biz_table('serials');
alter table serials add column if not exists imei text, add column if not exists item_id uuid, add column if not exists stock_item_id uuid,
  add column if not exists status text not null default 'in_stock', add column if not exists cost numeric,
  add column if not exists order_id uuid, add column if not exists sold_at timestamptz, add column if not exists customer text,
  add column if not exists phone text, add column if not exists warranty_until date, add column if not exists note text;
create index if not exists serials_imei on serials (business_id, imei);
select add_biz_table('repairs');
alter table repairs add column if not exists number text, add column if not exists customer text, add column if not exists phone text,
  add column if not exists device text, add column if not exists imei text, add column if not exists problem text,
  add column if not exists left_items text, add column if not exists technician text, add column if not exists due date,
  add column if not exists price numeric not null default 0, add column if not exists currency text not null default 'USD',
  add column if not exists under_warranty boolean not null default false, add column if not exists status text not null default 'received',
  add column if not exists stages jsonb not null default '{}'::jsonb, add column if not exists note text;
alter table payments add column if not exists repair_id uuid;

-- ===================== parts/15-momo-agent.sql =====================
-- LaaLa · mobile money agent (Dec 2026). Safe to run again.
-- Every cash in / cash out / float purchase, and balance counts (kind = count, balances jsonb).
select add_biz_table('momo_tx');
alter table momo_tx add column if not exists kind text not null default 'cash_in', add column if not exists network text,
  add column if not exists currency text not null default 'LRD', add column if not exists amount numeric not null default 0,
  add column if not exists commission numeric not null default 0, add column if not exists phone text, add column if not exists customer text,
  add column if not exists id_no text, add column if not exists ref text, add column if not exists balances jsonb,
  add column if not exists by_name text, add column if not exists at timestamptz not null default now();

-- ===================== parts/16-hardware.sql =====================
-- LaaLa · hardware and building materials (Dec 2026). Safe to run again.
-- Big packs get their own name (bundle, bag, box); deliveries to the site with a delivery note.
alter table menu_items add column if not exists pack_name text;
select add_biz_table('deliveries');
alter table deliveries add column if not exists order_id uuid, add column if not exists number text, add column if not exists customer text,
  add column if not exists phone text, add column if not exists address text, add column if not exists due date,
  add column if not exists driver text, add column if not exists vehicle text, add column if not exists fee numeric not null default 0,
  add column if not exists currency text not null default 'LRD', add column if not exists status text not null default 'waiting',
  add column if not exists stages jsonb not null default '{}'::jsonb, add column if not exists received_by text;

-- ===================== parts/17-production.sql =====================
-- LaaLa · bakery and water factory (Dec 2026). Safe to run again.
-- Production: materials used (kind make) and goods made (kind made); recipes; distributors on credit.
alter table stock_moves drop constraint if exists stock_moves_kind_check;
alter table stock_moves add constraint stock_moves_kind_check check (kind in ('purchase','sale','waste','adjust','count','return','make','made'));
alter table menu_items add column if not exists production jsonb;   -- {yield, inputs: [{stock_item_id, qty}]}
alter table customers add column if not exists distributor boolean not null default false, add column if not exists route text;
select add_biz_table('production_runs');
alter table production_runs add column if not exists item_id uuid, add column if not exists name text,
  add column if not exists batches numeric not null default 1, add column if not exists qty_expected numeric not null default 0,
  add column if not exists qty_made numeric not null default 0, add column if not exists unit_cost numeric,
  add column if not exists materials jsonb not null default '[]'::jsonb, add column if not exists day date,
  add column if not exists by_name text, add column if not exists at timestamptz not null default now();

-- ===================== parts/18-rental.sql =====================
-- LaaLa · hall, chair and tent rental (Dec 2026). Safe to run again.
select add_biz_table('rental_items');
alter table rental_items add column if not exists name text, add column if not exists kind text not null default 'item',
  add column if not exists qty_owned int not null default 1, add column if not exists price numeric not null default 0,
  add column if not exists currency text not null default 'LRD', add column if not exists per text not null default 'day',
  add column if not exists replace_cost numeric not null default 0, add column if not exists active boolean not null default true;
select add_biz_table('rentals');
alter table rentals add column if not exists number text, add column if not exists customer text, add column if not exists phone text,
  add column if not exists event text, add column if not exists address text, add column if not exists start date, add column if not exists finish date,
  add column if not exists lines jsonb not null default '[]'::jsonb, add column if not exists status text not null default 'booked',
  add column if not exists charges_usd numeric not null default 0, add column if not exists charges_note text,
  add column if not exists stages jsonb not null default '{}'::jsonb;
alter table payments add column if not exists rental_id uuid;

-- ===================== parts/19-church.sql =====================
-- LaaLa · church or ministry (Dec 2026). Safe to run again.
-- Giving is saved in payments (gift_type, giver, member_id, pledge_id) so it shows in Money and the cash count.
alter table payments add column if not exists gift_type text, add column if not exists giver text,
  add column if not exists member_id uuid, add column if not exists pledge_id uuid;
select add_biz_table('church_members');
alter table church_members add column if not exists name text, add column if not exists phone text, add column if not exists grp text,
  add column if not exists birthday date, add column if not exists address text, add column if not exists joined date,
  add column if not exists active boolean not null default true;
select add_biz_table('pledges');
alter table pledges add column if not exists member_id uuid, add column if not exists name text, add column if not exists purpose text,
  add column if not exists amount numeric not null default 0, add column if not exists currency text not null default 'USD', add column if not exists due date;
select add_biz_table('services');
alter table services add column if not exists name text, add column if not exists day date, add column if not exists men int not null default 0,
  add column if not exists women int not null default 0, add column if not exists children int not null default 0,
  add column if not exists visitors int not null default 0, add column if not exists total int not null default 0;
select add_biz_table('expense_requests');
alter table expense_requests add column if not exists description text, add column if not exists amount numeric not null default 0,
  add column if not exists currency text not null default 'LRD', add column if not exists requested_by text,
  add column if not exists status text not null default 'pending', add column if not exists decided_by text, add column if not exists decided_at timestamptz;

-- ===================== parts/20-books-tax.sql =====================
-- LaaLa · books and taxes (Dec 2026). Safe to run again.
-- Costs paid from the bank, office safe or mobile money (not the till drawer) are expenses with paid_from.
alter table expenses add column if not exists paid_from text;
-- PAYE taken out of a payslip
alter table payroll add column if not exists paye numeric not null default 0;
-- Bills to pay: rent, light, water, internet, loans (once or every month)
select add_biz_table('bills');
alter table bills add column if not exists name text, add column if not exists payee text,
  add column if not exists amount numeric not null default 0, add column if not exists currency text not null default 'USD',
  add column if not exists due date, add column if not exists repeat text not null default 'none',
  add column if not exists status text not null default 'open', add column if not exists paid_at timestamptz,
  add column if not exists paid_from text, add column if not exists paid_by text, add column if not exists ref text;
-- Taxes marked paid, with the bank receipt number and a photo of the slip
select add_biz_table('tax_payments');
alter table tax_payments add column if not exists kind text, add column if not exists period text, add column if not exists name text,
  add column if not exists due date, add column if not exists amount numeric not null default 0,
  add column if not exists currency text not null default 'LRD', add column if not exists rate numeric,
  add column if not exists worked_out_usd numeric, add column if not exists paid_on date, add column if not exists receipt_no text,
  add column if not exists method text, add column if not exists slip text, add column if not exists paid_by text,
  add column if not exists void boolean not null default false;

-- ===================== parts/21-hospitality.sql =====================
-- LaaLa · restaurant and lodge (Dec 2026). Safe to run again.
-- Housekeeping: clean, dirty (needs cleaning), out (out of order)
alter table rooms add column if not exists housekeeping text not null default 'clean',
  add column if not exists out_reason text, add column if not exists cleaned_by text, add column if not exists cleaned_at timestamptz;
-- Room types can be the business's own words ("Deluxe", "Family room")
alter table rooms alter column type set default 'Standard room';
-- Guest register on each stay
alter table stays add column if not exists id_type text, add column if not exists id_no text, add column if not exists nationality text,
  add column if not exists address text, add column if not exists coming_from text, add column if not exists going_to text,
  add column if not exists purpose text, add column if not exists guests int, add column if not exists reservation_id uuid;
-- A booking for one room, with a deposit paid before arrival
alter table reservations add column if not exists room_id uuid;
alter table payments add column if not exists reservation_id uuid;
-- Restaurant: a bill joined into another table's bill
alter table orders add column if not exists merged_into uuid;
alter table orders drop constraint if exists orders_status_check;
alter table orders add constraint orders_status_check check (status in ('open','paid','void','invoiced','pending','rejected','merged'));

-- ===================== parts/22-licences.sql =====================
-- LaaLa · licences (Dec 2026). Safe to run again.
-- Plans and prices, the free trial, the 7-day reminder, 7 days of grace and then read-only,
-- renewal with Orange Money / MTN MoMo (the product owner confirms the payment), discounts
-- (3+ businesses, founding clients) and the referral reward. Clients can never change their own licence.

-- ---------- the product owner's prices and rules (one row) ----------
create table if not exists platform_settings (
  id int primary key default 1 check (id = 1),
  prices jsonb not null default '{"Starter":10,"Business":25,"Pro":45}'::jsonb,   -- US$ a month
  trial_days int not null default 30,
  remind_days int not null default 7,
  grace_days int not null default 7,
  multi_min int not null default 3,          -- an owner with this many businesses or more…
  multi_pct numeric not null default 20,     -- …gets this % off each
  founding_limit int not null default 50,    -- the first clients…
  founding_pct numeric not null default 30,  -- …get this % off for life
  referral_months int not null default 1,    -- free months for bringing a new client who pays
  orange_number text, mtn_number text, pay_name text, support_phone text,
  updated_at timestamptz not null default now()
);
insert into platform_settings (id) values (1) on conflict (id) do nothing;
alter table platform_settings enable row level security;   -- read only through the functions below
revoke all on platform_settings from anon, authenticated;

-- ---------- each business: founding client, referral code, who referred it ----------
alter table businesses add column if not exists founding boolean not null default false,
  add column if not exists ref_code text, add column if not exists referred_by uuid references businesses(id);
update businesses set ref_code = upper(substr(md5(id::text || random()::text), 1, 6)) where ref_code is null;
alter table businesses alter column ref_code set default upper(substr(md5(gen_random_uuid()::text), 1, 6));
create unique index if not exists businesses_ref_code on businesses (ref_code);
alter table businesses drop constraint if exists businesses_plan_check;

-- Clients cannot change their plan, licence, founding offer or referral either.
create or replace function guard_business() returns trigger language plpgsql set search_path = public as $$
begin
  -- people using the app (anon / authenticated) need the product owner; the database owner's own SQL is allowed
  if current_user in ('authenticated', 'anon') and not is_admin() and (
       new.type is distinct from old.type or new.modules is distinct from old.modules or new.plan is distinct from old.plan
    or new.billing is distinct from old.billing or new.licence_until is distinct from old.licence_until
    or new.status is distinct from old.status or new.owner_email is distinct from old.owner_email or new.notes is distinct from old.notes
    or new.founding is distinct from old.founding or new.ref_code is distinct from old.ref_code or new.referred_by is distinct from old.referred_by) then
    raise exception 'Only % can change the business type, parts, plan or licence', 'the product owner';
  end if;
  return new;
end $$;

-- ---------- licence state ----------
-- trial / paid: open · grace: ended but still open for grace_days · readonly: can look, not change · suspended
create or replace function licence_state(b businesses) returns text language sql stable security definer set search_path = public as $$
  select case
    when b.status = 'suspended' then 'suspended'
    when b.licence_until is null then 'paid'
    when b.licence_until >= current_date then case when b.plan = 'Trial' then 'trial' else 'paid' end
    when b.licence_until + (select grace_days from platform_settings where id = 1) >= current_date then 'grace'
    else 'readonly' end
$$;
create or replace function biz_writable() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select licence_state(b) not in ('readonly', 'suspended') from businesses b where b.id = my_business()), false)
$$;
grant execute on function biz_writable() to authenticated;

-- Every business table: no adding or changing records once the licence is read-only.
-- (The activity log, clock in/out and device records stay open, so people can still sign in and look.)
do $$ declare t text; begin
  for t in select c.table_name from information_schema.columns c join information_schema.tables x on x.table_name = c.table_name and x.table_schema = 'public' and x.table_type = 'BASE TABLE'
           where c.table_schema = 'public' and c.column_name = 'business_id'
             and exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.table_name and p.policyname = c.table_name || '_add')
             and c.table_name not in ('activity_log', 'attendance', 'devices', 'licence_payments') loop
    execute format('drop policy if exists %I on %I', t || '_add', t);
    execute format('create policy %I on %I for insert with check (business_id = my_business() and biz_writable())', t || '_add', t);
    execute format('drop policy if exists %I on %I', t || '_change', t);
    execute format('create policy %I on %I for update using (business_id = my_business()) with check (business_id = my_business() and biz_writable())', t || '_change', t);
  end loop;
end $$;
-- Tables added later with add_biz_table() follow the same rule.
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
  execute format('create policy %I on %I for insert with check (business_id = my_business() and biz_writable())', t || '_add', t);
  execute format('drop policy if exists %I on %I', t || '_change', t);
  execute format('create policy %I on %I for update using (business_id = my_business()) with check (business_id = my_business() and biz_writable())', t || '_change', t);
  execute format('grant select, insert, update on %I to authenticated', t);
  execute format('revoke delete on %I from authenticated, anon', t);
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = t) then
    execute format('alter publication supabase_realtime add table %I', t);
  end if;
end $$;
revoke all on function add_biz_table(text) from public, anon, authenticated;

-- ---------- prices ----------
-- The best discount a business has: founding client (for life) or an owner with several businesses.
create or replace function licence_discount(b_id uuid) returns jsonb language sql stable security definer set search_path = public as $$
  with s as (select * from platform_settings where id = 1), b as (select * from businesses where id = b_id),
  n as (select count(*) c from businesses x, b where lower(x.owner_email) = lower(b.owner_email) and x.status = 'active')
  select case
    when (select founding from b) and (select founding_pct from s) >= case when (select c from n) >= (select multi_min from s) then (select multi_pct from s) else 0 end
      then jsonb_build_object('pct', (select founding_pct from s), 'why', 'Founding client')
    when (select c from n) >= (select multi_min from s)
      then jsonb_build_object('pct', (select multi_pct from s), 'why', (select c from n) || ' businesses')
    else jsonb_build_object('pct', 0, 'why', null) end
$$;
-- Price in US$ of one renewal: monthly = 1 month; annual = 12 months for the price of 10.
create or replace function licence_price(b_id uuid, p_plan text, p_billing text) returns numeric language sql stable security definer set search_path = public as $$
  select round(((select (prices->>p_plan)::numeric from platform_settings where id = 1) * case when p_billing = 'annual' then 10 else 1 end)
    * (100 - (licence_discount(b_id)->>'pct')::numeric) / 100, 2)
$$;
revoke all on function licence_state(businesses), licence_discount(uuid), licence_price(uuid, text, text) from public, anon, authenticated;

-- ---------- renewal payments ----------
create table if not exists licence_payments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id),
  kind text not null default 'renewal' check (kind in ('renewal', 'referral', 'manual')),
  plan text, billing text, months int not null default 1,
  amount_usd numeric not null default 0, discount_pct numeric not null default 0,
  method text, ref text, payer_phone text,
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'rejected')),
  note text, created_at timestamptz not null default now(), created_by uuid default auth.uid(),
  decided_at timestamptz, until_after date
);
create unique index if not exists licence_payments_ref on licence_payments (lower(ref)) where ref is not null and status <> 'rejected';
alter table licence_payments enable row level security;
drop policy if exists licence_payments_read on licence_payments;
create policy licence_payments_read on licence_payments for select using (business_id = my_business());
revoke all on licence_payments from anon;
revoke insert, update, delete on licence_payments from authenticated;
grant select on licence_payments to authenticated;

-- What the client app needs: its state, prices after discount, where to pay, its payments, its referral code.
create or replace function licence_info() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare b businesses; s platform_settings;
begin
  select * into b from businesses where id = my_business(); if b.id is null then return null; end if;
  select * into s from platform_settings where id = 1;
  return jsonb_build_object('state', licence_state(b), 'plan', b.plan, 'billing', b.billing, 'until', b.licence_until,
    'grace_days', s.grace_days, 'remind_days', s.remind_days, 'trial_days', s.trial_days, 'discount', licence_discount(b.id),
    'prices', (select jsonb_object_agg(k, jsonb_build_object('base', v::numeric, 'monthly', licence_price(b.id, k, 'monthly'), 'annual', licence_price(b.id, k, 'annual')))
               from jsonb_each_text(s.prices) e(k, v)),
    'orange', s.orange_number, 'mtn', s.mtn_number, 'pay_name', s.pay_name, 'support', s.support_phone,
    'founding', b.founding, 'ref_code', b.ref_code, 'referral_months', s.referral_months,
    'payments', coalesce((select jsonb_agg(to_jsonb(p) - 'created_by' order by p.created_at desc) from (select * from licence_payments where business_id = b.id order by created_at desc limit 12) p), '[]'::jsonb));
end $$;

-- The client sent the money by Orange Money or MTN MoMo: record it for the product owner to confirm.
create or replace function request_renewal(p_plan text, p_billing text, p_method text, p_ref text, p_phone text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare b uuid := my_business(); amt numeric; row licence_payments;
begin
  if b is null then raise exception 'Sign in first'; end if;
  if p_billing not in ('monthly', 'annual') then raise exception 'Choose monthly or yearly'; end if;
  if not exists (select 1 from platform_settings, jsonb_object_keys(prices) k where k = p_plan) then raise exception 'Choose a plan'; end if;
  if p_method not in ('Orange Money', 'MTN MoMo') then raise exception 'Pay with Orange Money or MTN MoMo'; end if;
  if length(trim(coalesce(p_ref, ''))) < 5 then raise exception 'Enter the transaction ID from the payment message'; end if;
  if exists (select 1 from licence_payments where lower(ref) = lower(trim(p_ref)) and status <> 'rejected') then raise exception 'That transaction ID was already used'; end if;
  if (select count(*) from licence_payments where business_id = b and status = 'pending') >= 3 then raise exception 'You already have payments waiting. Please wait for them to be confirmed.'; end if;
  amt := licence_price(b, p_plan, p_billing);
  insert into licence_payments (business_id, kind, plan, billing, months, amount_usd, discount_pct, method, ref, payer_phone)
  values (b, 'renewal', p_plan, p_billing, case when p_billing = 'annual' then 12 else 1 end, amt, (licence_discount(b)->>'pct')::numeric, p_method, trim(p_ref), nullif(trim(coalesce(p_phone, '')), ''))
  returning * into row;
  return to_jsonb(row) - 'created_by';
end $$;

-- ---------- the product owner's side ----------
create or replace function admin_platform() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin perform admin_check(); return (select to_jsonb(s) from platform_settings s where id = 1); end $$;
create or replace function admin_save_platform(p jsonb) returns void language plpgsql security definer set search_path = public as $$
begin
  perform admin_check();
  update platform_settings set
    prices = coalesce(p->'prices', prices), trial_days = coalesce((p->>'trial_days')::int, trial_days), remind_days = coalesce((p->>'remind_days')::int, remind_days),
    grace_days = coalesce((p->>'grace_days')::int, grace_days), multi_min = coalesce((p->>'multi_min')::int, multi_min), multi_pct = coalesce((p->>'multi_pct')::numeric, multi_pct),
    founding_limit = coalesce((p->>'founding_limit')::int, founding_limit), founding_pct = coalesce((p->>'founding_pct')::numeric, founding_pct),
    referral_months = coalesce((p->>'referral_months')::int, referral_months),
    orange_number = case when p ? 'orange_number' then nullif(trim(p->>'orange_number'), '') else orange_number end,
    mtn_number = case when p ? 'mtn_number' then nullif(trim(p->>'mtn_number'), '') else mtn_number end,
    pay_name = case when p ? 'pay_name' then nullif(trim(p->>'pay_name'), '') else pay_name end,
    support_phone = case when p ? 'support_phone' then nullif(trim(p->>'support_phone'), '') else support_phone end,
    updated_at = now() where id = 1;
end $$;

create or replace function admin_list_payments() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform admin_check();
  return coalesce((select jsonb_agg(to_jsonb(p) - 'created_by' || jsonb_build_object('business', b.name) order by (p.status = 'pending') desc, p.created_at desc)
    from (select * from licence_payments order by created_at desc limit 300) p join businesses b on b.id = p.business_id), '[]'::jsonb);
end $$;

-- Months added to a licence: from its end date, or from today if it already ended.
create or replace function add_licence_months(b_id uuid, n int) returns date language plpgsql security definer set search_path = public as $$
declare d date;
begin
  update businesses set licence_until = (greatest(coalesce(licence_until, current_date), current_date) + make_interval(months => n))::date
  where id = b_id returning licence_until into d;
  return d;
end $$;
revoke all on function add_licence_months(uuid, int) from public, anon, authenticated;

create or replace function admin_confirm_payment(p_id uuid) returns date language plpgsql security definer set search_path = public as $$
declare p licence_payments; d date; b businesses; first boolean; s platform_settings; rd date;
begin
  perform admin_check();
  select * into p from licence_payments where id = p_id for update;
  if p.id is null then raise exception 'No such payment'; end if;
  if p.status <> 'pending' then raise exception 'This payment was already %', p.status; end if;
  select * into s from platform_settings where id = 1;
  first := not exists (select 1 from licence_payments where business_id = p.business_id and kind = 'renewal' and status = 'confirmed');
  update businesses set plan = coalesce(p.plan, plan), billing = coalesce(p.billing, billing) where id = p.business_id;
  d := add_licence_months(p.business_id, p.months);
  update licence_payments set status = 'confirmed', decided_at = now(), until_after = d where id = p_id;
  -- referral: the first payment of a referred client gives the business that brought it free months
  select * into b from businesses where id = p.business_id;
  if first and b.referred_by is not null and s.referral_months > 0 then
    rd := add_licence_months(b.referred_by, s.referral_months);
    insert into licence_payments (business_id, kind, months, status, note, decided_at, until_after)
    values (b.referred_by, 'referral', s.referral_months, 'confirmed', 'Free for bringing ' || b.name, now(), rd);
  end if;
  return d;
end $$;
create or replace function admin_reject_payment(p_id uuid, p_note text) returns void language plpgsql security definer set search_path = public as $$
begin
  perform admin_check();
  update licence_payments set status = 'rejected', decided_at = now(), note = nullif(trim(coalesce(p_note, '')), '') where id = p_id and status = 'pending';
end $$;

-- Clients list: now with licence state, discount, founding, referral code and payments waiting.
create or replace function admin_list_clients() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform admin_check();
  return coalesce((select jsonb_agg(x order by x->>'name') from (
    select jsonb_build_object(
      'id', b.id, 'name', b.name, 'type', b.type, 'modules', b.modules, 'plan', b.plan, 'billing', b.billing,
      'licence_until', b.licence_until, 'status', b.status, 'owner_email', b.owner_email, 'contact_phone', b.contact_phone,
      'notes', b.notes, 'created_at', b.created_at, 'state', licence_state(b), 'founding', b.founding, 'ref_code', b.ref_code,
      'referred_by', (select r.ref_code from businesses r where r.id = b.referred_by), 'discount', licence_discount(b.id),
      'price_monthly', case when b.plan is not null and b.plan <> 'Trial' then licence_price(b.id, b.plan, 'monthly') end,
      'pending', (select count(*) from licence_payments p where p.business_id = b.id and p.status = 'pending'),
      'logins', (select count(*) from members m where m.business_id = b.id),
      'owner_joined', exists (select 1 from members m where m.business_id = b.id and m.role = 'owner'),
      'last_used', (select max(a.at) from activity_log a where a.business_id = b.id)) as x
    from businesses b) s), '[]'::jsonb);
end $$;

-- New clients: a free trial unless a date is given, founding offer for the first clients, optional referral code.
create or replace function admin_create_client(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare b uuid; em text := lower(trim(coalesce(p->>'owner_email', ''))); s platform_settings; ref uuid;
begin
  perform admin_check();
  select * into s from platform_settings where id = 1;
  if coalesce(trim(p->>'name'), '') = '' then raise exception 'Enter the business name'; end if;
  if em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter the owner''s email'; end if;
  if exists (select 1 from members m join auth.users u on u.id = m.user_id where lower(u.email) = em) then
    raise exception 'That email already belongs to a business. Use another email for this owner.';
  end if;
  if coalesce(trim(p->>'referred_by'), '') <> '' then
    select id into ref from businesses where ref_code = upper(trim(p->>'referred_by'));
    if ref is null then raise exception 'No client has the referral code %', upper(trim(p->>'referred_by')); end if;
  end if;
  insert into businesses (name, type, modules, plan, billing, licence_until, status, owner_email, contact_phone, notes, founding, referred_by)
  values (trim(p->>'name'), coalesce(nullif(p->>'type', ''), 'shop'), coalesce(p->'modules', '{}'::jsonb),
          coalesce(nullif(p->>'plan', ''), 'Trial'), coalesce(nullif(p->>'billing', ''), 'monthly'),
          coalesce(nullif(p->>'licence_until', '')::date, current_date + s.trial_days), 'active', em, nullif(p->>'contact_phone', ''), nullif(p->>'notes', ''),
          case when p ? 'founding' then (p->>'founding')::boolean else (select count(*) from businesses where founding) < s.founding_limit end, ref)
  returning id into b;
  insert into invites (business_id, email, role) values (b, em, 'owner');
  return b;
end $$;

-- Change a client. Only the keys given are changed.
create or replace function admin_update_client(p_id uuid, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare em text; ref uuid;
begin
  perform admin_check();
  if not exists (select 1 from businesses where id = p_id) then raise exception 'No such client'; end if;
  if p ? 'referred_by' and coalesce(trim(p->>'referred_by'), '') <> '' then
    select id into ref from businesses where ref_code = upper(trim(p->>'referred_by')) and id <> p_id;
    if ref is null then raise exception 'No other client has the referral code %', upper(trim(p->>'referred_by')); end if;
  end if;
  update businesses set
    name          = case when p ? 'name' and trim(p->>'name') <> '' then trim(p->>'name') else name end,
    type          = case when p ? 'type' then p->>'type' else type end,
    modules       = case when p ? 'modules' then coalesce(p->'modules', '{}'::jsonb) else modules end,
    plan          = case when p ? 'plan' then nullif(p->>'plan', '') else plan end,
    billing       = case when p ? 'billing' then nullif(p->>'billing', '') else billing end,
    licence_until = case when p ? 'licence_until' then nullif(p->>'licence_until', '')::date else licence_until end,
    status        = case when p ? 'status' then p->>'status' else status end,
    contact_phone = case when p ? 'contact_phone' then nullif(p->>'contact_phone', '') else contact_phone end,
    notes         = case when p ? 'notes' then nullif(p->>'notes', '') else notes end,
    founding      = case when p ? 'founding' then (p->>'founding')::boolean else founding end,
    referred_by   = case when p ? 'referred_by' then ref else referred_by end
  where id = p_id;
  em := lower(trim(coalesce(p->>'owner_email', '')));
  if em <> '' and em is distinct from (select lower(owner_email) from businesses where id = p_id) then
    update businesses set owner_email = em where id = p_id;
    insert into invites (business_id, email, role) values (p_id, em, 'owner')
      on conflict (business_id, lower(email)) where used_at is null do nothing;
  end if;
end $$;

revoke all on function licence_info(), request_renewal(text, text, text, text, text), admin_platform(), admin_save_platform(jsonb),
  admin_list_payments(), admin_confirm_payment(uuid), admin_reject_payment(uuid, text), admin_list_clients(), admin_create_client(jsonb), admin_update_client(uuid, jsonb) from public, anon;
grant execute on function licence_info(), request_renewal(text, text, text, text, text), admin_platform(), admin_save_platform(jsonb),
  admin_list_payments(), admin_confirm_payment(uuid), admin_reject_payment(uuid, text), admin_list_clients(), admin_create_client(jsonb), admin_update_client(uuid, jsonb) to authenticated;

-- ===================== parts/23-privacy.sql =====================
-- Part 23: Terms of use, privacy requests and closing a client's records.
-- The owner accepts the Terms once per version (kept on the business).
-- The owner can ask for the business and its records to be deleted; the product owner does it from the console.

alter table businesses
  add column if not exists terms_version text,
  add column if not exists terms_at timestamptz,
  add column if not exists terms_by text;

-- Same rule as before, plus: the terms record can only be set through accept_terms().
create or replace function guard_business() returns trigger language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon') and not is_admin() and (
       new.type is distinct from old.type or new.modules is distinct from old.modules or new.plan is distinct from old.plan
    or new.billing is distinct from old.billing or new.licence_until is distinct from old.licence_until
    or new.status is distinct from old.status or new.owner_email is distinct from old.owner_email or new.notes is distinct from old.notes
    or new.founding is distinct from old.founding or new.ref_code is distinct from old.ref_code or new.referred_by is distinct from old.referred_by
    or new.terms_version is distinct from old.terms_version or new.terms_at is distinct from old.terms_at or new.terms_by is distinct from old.terms_by) then
    raise exception 'Only % can change the business type, parts, plan or licence', 'the product owner';
  end if;
  return new;
end $$;

create or replace function accept_terms(p_version text) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare t timestamptz := now();
begin
  if my_role() is distinct from 'owner' then raise exception 'Only the business owner can accept the terms'; end if;
  if coalesce(trim(p_version), '') = '' then raise exception 'Missing terms version'; end if;
  update businesses set terms_version = p_version, terms_at = t,
    terms_by = (select email from members where user_id = auth.uid())
  where id = my_business();
  return t;
end $$;
revoke all on function accept_terms(text) from public, anon;
grant execute on function accept_terms(text) to authenticated;

-- Requests from clients (for now: delete my business and records).
create table if not exists data_requests (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  kind        text not null default 'delete' check (kind in ('delete')),
  note        text,
  by_email    text,
  status      text not null default 'open' check (status in ('open', 'cancelled', 'done')),
  created_at  timestamptz not null default now(),
  closed_at   timestamptz
);
alter table data_requests enable row level security;
revoke all on data_requests from anon, authenticated;
grant select on data_requests to authenticated;
drop policy if exists data_requests_read on data_requests;
create policy data_requests_read on data_requests for select to authenticated using (business_id = my_business());

create or replace function request_deletion(p_note text) returns uuid
language plpgsql security definer set search_path = public as $$
declare r uuid;
begin
  if my_role() is distinct from 'owner' then raise exception 'Only the business owner can ask for this'; end if;
  if exists (select 1 from data_requests where business_id = my_business() and status = 'open') then
    raise exception 'You already asked. We will contact you.';
  end if;
  insert into data_requests (business_id, note, by_email)
  values (my_business(), left(p_note, 500), (select email from members where user_id = auth.uid())) returning id into r;
  return r;
end $$;
create or replace function cancel_deletion() returns void
language plpgsql security definer set search_path = public as $$
begin
  if my_role() is distinct from 'owner' then raise exception 'Only the business owner can do this'; end if;
  update data_requests set status = 'cancelled', closed_at = now() where business_id = my_business() and status = 'open';
end $$;
revoke all on function request_deletion(text), cancel_deletion() from public, anon;
grant execute on function request_deletion(text), cancel_deletion() to authenticated;

create or replace function admin_list_requests() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform admin_check();
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'business_id', r.business_id, 'business', b.name,
      'kind', r.kind, 'note', r.note, 'by_email', r.by_email, 'status', r.status, 'created_at', r.created_at) order by r.created_at desc)
    from data_requests r join businesses b on b.id = r.business_id where r.status = 'open'), '[]'::jsonb);
end $$;

-- Deletes a business and every record it has. Cannot be undone.
-- The exact business name must be typed to confirm. Logins in Supabase Authentication are removed by hand.
create or replace function admin_delete_business(p_id uuid, p_confirm text) returns int
language plpgsql security definer set search_path = public as $$
declare b businesses; t text; n int := 0; left_over int; pass int := 0; c int;
begin
  perform admin_check();
  select * into b from businesses where id = p_id;
  if b.id is null then raise exception 'No such client'; end if;
  if p_confirm is distinct from b.name then raise exception 'Type the business name exactly to confirm'; end if;
  update businesses set referred_by = null where referred_by = p_id;
  -- tables may point at each other, so go round until everything is gone
  loop
    pass := pass + 1; left_over := 0;
    for t in select c2.table_name from information_schema.columns c2 join information_schema.tables t2
               on t2.table_name = c2.table_name and t2.table_schema = c2.table_schema
             where c2.table_schema = 'public' and c2.column_name = 'business_id' and t2.table_type = 'BASE TABLE'
               and c2.table_name not in ('members', 'data_requests') loop
      begin
        execute format('delete from %I where business_id = $1', t) using p_id;
        get diagnostics c = row_count; n := n + c;
      exception when foreign_key_violation then left_over := left_over + 1;
      end;
    end loop;
    exit when left_over = 0;
    if pass > 10 then raise exception 'Could not remove all records (linked tables)'; end if;
  end loop;
  delete from members where business_id = p_id;
  delete from businesses where id = p_id;
  return n;
end $$;
revoke all on function admin_list_requests(), admin_delete_business(uuid, text) from public, anon;
grant execute on function admin_list_requests(), admin_delete_business(uuid, text) to authenticated;

-- ===================== parts/24-review-fixes.sql =====================
-- Part 24: fixes from the full review (December 2026). Safe to run again.

-- ---------- 1. The product owner's notes about a client stay private ----------
-- Before: the notes sat on the businesses row, which every login of that client can read.
-- Now they live in a table only the product owner's console functions can read.
create table if not exists client_notes (
  business_id uuid primary key references businesses(id) on delete cascade deferrable initially deferred,   -- deferred: a new client's notes are saved before its row is finished
  notes       text,
  updated_at  timestamptz not null default now()
);
alter table client_notes enable row level security;          -- no policies: nobody reads it directly
revoke all on client_notes from anon, authenticated;

-- move any notes already written, then clear them from the client's row
insert into client_notes (business_id, notes)
  select id, notes from businesses where coalesce(notes, '') <> ''
  on conflict (business_id) do update set notes = excluded.notes, updated_at = now();
update businesses set notes = null where notes is not null;

-- Notes written through the console go to client_notes, never to the client's row.
create or replace function keep_notes_private() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.notes is distinct from old.notes then
    if coalesce(new.notes, '') = '' then delete from client_notes where business_id = new.id;
    else insert into client_notes (business_id, notes) values (new.id, new.notes)
           on conflict (business_id) do update set notes = excluded.notes, updated_at = now();
    end if;
  end if;
  new.notes := null;
  return new;
end $$;
-- Runs after businesses_guard (triggers run in name order), so the guard still checks who changes notes.
drop trigger if exists businesses_zz_notes on businesses;
create trigger businesses_zz_notes before insert or update on businesses for each row execute function keep_notes_private();
revoke all on function keep_notes_private() from public, anon, authenticated;

-- The console list reads the notes from client_notes (same as part 22 otherwise).
create or replace function admin_list_clients() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform admin_check();
  return coalesce((select jsonb_agg(x order by x->>'name') from (
    select jsonb_build_object(
      'id', b.id, 'name', b.name, 'type', b.type, 'modules', b.modules, 'plan', b.plan, 'billing', b.billing,
      'licence_until', b.licence_until, 'status', b.status, 'owner_email', b.owner_email, 'contact_phone', b.contact_phone,
      'notes', (select n.notes from client_notes n where n.business_id = b.id), 'created_at', b.created_at, 'state', licence_state(b), 'founding', b.founding, 'ref_code', b.ref_code,
      'referred_by', (select r.ref_code from businesses r where r.id = b.referred_by), 'discount', licence_discount(b.id),
      'price_monthly', case when b.plan is not null and b.plan <> 'Trial' then licence_price(b.id, b.plan, 'monthly') end,
      'pending', (select count(*) from licence_payments p where p.business_id = b.id and p.status = 'pending'),
      'logins', (select count(*) from members m where m.business_id = b.id),
      'owner_joined', exists (select 1 from members m where m.business_id = b.id and m.role = 'owner'),
      'last_used', (select max(a.at) from activity_log a where a.business_id = b.id)) as x
    from businesses b) s), '[]'::jsonb);
end $$;
revoke all on function admin_list_clients() from public, anon;
grant execute on function admin_list_clients() to authenticated;

-- Change a client. Only the keys given are changed. (Same as part 22, but notes go to client_notes.)
create or replace function admin_update_client(p_id uuid, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare em text; ref uuid;
begin
  perform admin_check();
  if not exists (select 1 from businesses where id = p_id) then raise exception 'No such client'; end if;
  if p ? 'referred_by' and coalesce(trim(p->>'referred_by'), '') <> '' then
    select id into ref from businesses where ref_code = upper(trim(p->>'referred_by')) and id <> p_id;
    if ref is null then raise exception 'No other client has the referral code %', upper(trim(p->>'referred_by')); end if;
  end if;
  update businesses set
    name          = case when p ? 'name' and trim(p->>'name') <> '' then trim(p->>'name') else name end,
    type          = case when p ? 'type' then p->>'type' else type end,
    modules       = case when p ? 'modules' then coalesce(p->'modules', '{}'::jsonb) else modules end,
    plan          = case when p ? 'plan' then nullif(p->>'plan', '') else plan end,
    billing       = case when p ? 'billing' then nullif(p->>'billing', '') else billing end,
    licence_until = case when p ? 'licence_until' then nullif(p->>'licence_until', '')::date else licence_until end,
    status        = case when p ? 'status' then p->>'status' else status end,
    contact_phone = case when p ? 'contact_phone' then nullif(p->>'contact_phone', '') else contact_phone end,
    founding      = case when p ? 'founding' then (p->>'founding')::boolean else founding end,
    referred_by   = case when p ? 'referred_by' then ref else referred_by end
  where id = p_id;
  -- notes: only the product owner sees them (client_notes)
  if p ? 'notes' then
    if coalesce(trim(p->>'notes'), '') = '' then delete from client_notes where business_id = p_id;
    else insert into client_notes (business_id, notes) values (p_id, trim(p->>'notes'))
           on conflict (business_id) do update set notes = excluded.notes, updated_at = now();
    end if;
  end if;
  em := lower(trim(coalesce(p->>'owner_email', '')));
  if em <> '' and em is distinct from (select lower(owner_email) from businesses where id = p_id) then
    update businesses set owner_email = em where id = p_id;
    insert into invites (business_id, email, role) values (p_id, em, 'owner')
      on conflict (business_id, lower(email)) where used_at is null do nothing;
  end if;
end $$;
revoke all on function admin_update_client(uuid, jsonb) from public, anon;
grant execute on function admin_update_client(uuid, jsonb) to authenticated;

select 'Part 24 done' as result,
  (select count(*) from businesses where notes is not null) as notes_left_on_client_rows;

-- ===================== parts/25-gift-cards.sql =====================
-- LaaLa · gift cards (Dec 2026). Safe to run again.
-- A gift card is sold for money (payments.gift_card_id, no order) and spent at the till
-- (payments.method = 'Gift card'). What is left on a card = its value minus its uses.
-- The money a business holds on unspent cards is money it owes its customers.
--
-- No card can be spent twice, also with the internet off:
--  * "One till" (default): only one device may take gift cards. It keeps its own list of uses,
--    so it can work offline. With only one device in the business, that device is the till.
--  * "Any till": every till may take gift cards, but each use goes straight to the database
--    through gift_spend(), which locks the card first. Needs the internet.
-- The database refuses any use that would take a card below zero, whatever the device says.

select add_biz_table('gift_cards');
alter table gift_cards add column if not exists code text not null default '',
  add column if not exists value numeric not null default 0, add column if not exists currency text not null default 'USD',
  add column if not exists buyer text, add column if not exists buyer_phone text,
  add column if not exists to_name text, add column if not exists to_phone text, add column if not exists message text,
  add column if not exists expires date, add column if not exists status text not null default 'active',
  add column if not exists sold_by text, add column if not exists sold_at timestamptz not null default now(),
  add column if not exists replaces uuid, add column if not exists note text;
create unique index if not exists gift_cards_code on gift_cards (business_id, code);
do $$ begin
  alter table gift_cards add constraint gift_cards_ok check (value > 0 and currency in ('USD', 'LRD') and status in ('active', 'blocked', 'cancelled') and length(code) >= 12);
exception when duplicate_object then null; end $$;

select add_biz_table('gift_card_uses');
alter table gift_card_uses add column if not exists card_id uuid not null, add column if not exists order_id uuid,
  add column if not exists amount numeric not null default 0, add column if not exists currency text not null default 'USD',
  add column if not exists kind text not null default 'spend', add column if not exists till uuid,
  add column if not exists by_name text, add column if not exists at timestamptz not null default now(),
  add column if not exists void boolean not null default false, add column if not exists void_reason text;
create index if not exists gift_card_uses_card on gift_card_uses (card_id);

alter table payments add column if not exists gift_card_id uuid;

-- A card's code, value and money cannot change once sold. A cancelled card stays cancelled.
create or replace function gift_card_protect() returns trigger language plpgsql as $$
begin
  new.code := old.code; new.value := old.value; new.currency := old.currency; new.sold_at := old.sold_at;
  if old.status = 'cancelled' then new.status := 'cancelled'; end if;
  if new.status = 'cancelled' and old.status <> 'cancelled' and exists (select 1 from gift_card_uses u where u.card_id = old.id and not u.void and not u.deleted) then
    raise exception 'This gift card has been used, so it cannot be cancelled';
  end if;
  return new;
end $$;
drop trigger if exists gift_cards_protect on gift_cards;
create trigger gift_cards_protect before update on gift_cards for each row execute function gift_card_protect();

-- Spending: checked here, with the card locked, so two tills can never spend the same money.
create or replace function gift_use_check() returns trigger language plpgsql as $$
declare c gift_cards; s jsonb; left_now numeric; rpc boolean := coalesce(current_setting('bd.gift_rpc', true), '') = 'on';
  one_dev uuid; n_dev int;
begin
  -- the same record uploaded again (for example after a void): the update rules below apply
  if exists (select 1 from gift_card_uses x where x.id = new.id) then return new; end if;
  select * into c from gift_cards where id = new.card_id and business_id = new.business_id for update;
  if not found then raise exception 'Gift card not found'; end if;
  new.currency := c.currency;
  if new.void or new.deleted then return new; end if;
  if not (new.amount > 0) then raise exception 'Gift card amount must be more than zero'; end if;
  if c.status <> 'active' and not (new.kind = 'moved' and c.status = 'blocked') then raise exception 'This gift card is %', c.status; end if;
  if c.expires is not null and c.expires < current_date - 1 then raise exception 'This gift card expired on %', c.expires; end if;
  select coalesce(sum(amount), 0) into left_now from gift_card_uses where card_id = c.id and not void and not deleted;
  left_now := c.value - left_now;
  if new.amount > left_now + 0.005 then raise exception 'Not enough on this gift card: % left', round(left_now, 2); end if;
  select settings->'gift' into s from businesses where id = new.business_id;
  if coalesce(s->>'mode', 'one') = 'any' then
    if not rpc then raise exception 'Gift cards need the internet at the till (Any till)'; end if;
  else
    if nullif(s->>'till', '') is not null then
      if new.till is null or new.till::text <> s->>'till' then raise exception 'Gift cards are taken only at the gift card till'; end if;
    else
      select count(*), min(id::text)::uuid into n_dev, one_dev from devices where business_id = new.business_id and not deleted;
      if n_dev <> 1 or new.till is distinct from one_dev then raise exception 'Choose the gift card till in Settings → Gift cards'; end if;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists gift_card_uses_check on gift_card_uses;
create trigger gift_card_uses_check before insert on gift_card_uses for each row execute function gift_use_check();

-- A use can only be voided (the money goes back on the card), never changed or brought back.
create or replace function gift_use_protect() returns trigger language plpgsql as $$
begin
  new.card_id := old.card_id; new.amount := old.amount; new.currency := old.currency; new.order_id := old.order_id;
  new.kind := old.kind; new.till := old.till; new.at := old.at;
  if old.void then new.void := true; end if;
  if old.deleted then new.deleted := true; end if;
  return new;
end $$;
drop trigger if exists gift_card_uses_protect on gift_card_uses;
create trigger gift_card_uses_protect before update on gift_card_uses for each row execute function gift_use_protect();

-- "Any till": spend from a card online, with the card locked. Returns the saved use.
create or replace function gift_spend(p jsonb) returns jsonb language plpgsql set search_path = public as $$
declare r gift_card_uses;
begin
  perform set_config('bd.gift_rpc', 'on', true);
  insert into gift_card_uses (id, card_id, order_id, amount, kind, till, by_name, at, created_by, device)
  values (coalesce((p->>'id')::uuid, gen_random_uuid()), (p->>'card_id')::uuid, nullif(p->>'order_id', '')::uuid, (p->>'amount')::numeric,
          coalesce(nullif(p->>'kind', ''), 'spend'), nullif(p->>'till', '')::uuid, p->>'by_name', now(), p->>'by_name', p->>'device')
  returning * into r;
  perform set_config('bd.gift_rpc', '', true);
  return to_jsonb(r);
end $$;
revoke all on function gift_spend(jsonb) from public, anon;
grant execute on function gift_spend(jsonb) to authenticated;

-- ===================== parts/26-points-and-balance.sql =====================
-- LaaLa · loyalty points list and the public gift card balance page (Dec 2026). Safe to run again.

-- ---------- loyalty points ----------
-- Every earn and use is its own line, so two tills working offline never overwrite each other's points.
-- A customer's points = customers.points (what they had before this list) + the lines that are not void.
select add_biz_table('points_moves');
alter table points_moves add column if not exists customer_id uuid not null, add column if not exists order_id uuid,
  add column if not exists points numeric not null default 0, add column if not exists kind text not null default 'earn',
  add column if not exists note text, add column if not exists by_name text,
  add column if not exists at timestamptz not null default now(), add column if not exists void boolean not null default false;
create index if not exists points_moves_customer on points_moves (customer_id);
do $$ begin
  alter table points_moves add constraint points_moves_ok check (kind in ('earn', 'use', 'add', 'take') and points = round(points)
    and ((kind in ('earn', 'add') and points > 0) or (kind in ('use', 'take') and points < 0)));
exception when duplicate_object then null; end $$;
-- A line cannot be changed afterwards, only made void (a voided sale gives its points back).
create or replace function points_protect() returns trigger language plpgsql as $$
begin
  new.customer_id := old.customer_id; new.order_id := old.order_id; new.points := old.points; new.kind := old.kind; new.at := old.at;
  if old.void then new.void := true; end if;
  return new;
end $$;
drop trigger if exists points_moves_protect on points_moves;
create trigger points_moves_protect before update on points_moves for each row execute function points_protect();

-- ---------- gift card balance page (balance.html) ----------
-- Anyone with a card can see what is left on it, with no login. Safe against guessing:
--  * codes are 12 letters and numbers from 32 signs (about 1 in a billion billion chance per guess);
--  * each phone or computer may get 10 wrong codes an hour, and a business 200 wrong codes an hour from everyone together;
--  * the page shows only the value, what is left, the end date and the last 4 signs: never names or phone numbers.
create table if not exists gift_checks (id bigserial primary key, business_id uuid not null, who text not null, ok boolean not null, at timestamptz not null default now());
create index if not exists gift_checks_who on gift_checks (who, at);
create index if not exists gift_checks_biz on gift_checks (business_id, at);
alter table gift_checks enable row level security;
revoke all on gift_checks from public, anon, authenticated;

-- Name, logo and colour for the top of the page.
create or replace function gift_page(b uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('name', name, 'logo', coalesce(settings->>'logo', ''), 'color', coalesce(settings->>'color', ''),
    'phone', coalesce(settings->>'phone', ''), 'whatsapp', coalesce(settings->>'whatsapp', ''))
  from businesses where id = b and status <> 'suspended'
$$;

create or replace function gift_balance(b uuid, p_code text) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare h jsonb; v_who text; v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')); g gift_cards; used numeric; st text; hit boolean;
begin
  begin h := nullif(current_setting('request.headers', true), '')::jsonb; exception when others then h := null; end;
  v_who := coalesce(nullif(h->>'cf-connecting-ip', ''), nullif(trim(split_part(coalesce(h->>'x-forwarded-for', ''), ',', 1)), ''), 'unknown');
  if not exists (select 1 from businesses where id = b) then return jsonb_build_object('error', 'This link is not complete. Ask the shop for the right link.'); end if;
  if (select count(*) from gift_checks where who = v_who and not ok and at > now() - interval '1 hour') >= 10 then
    return jsonb_build_object('error', 'Too many wrong codes. Please try again in an hour.'); end if;
  if (select count(*) from gift_checks where business_id = b and not ok and at > now() - interval '1 hour') >= 200 then
    return jsonb_build_object('error', 'The balance check is busy. Please try again later, or ask at the shop.'); end if;
  if (select count(*) from gift_checks where who = v_who and at > now() - interval '1 hour') >= 60 then
    return jsonb_build_object('error', 'Too many checks. Please try again in an hour.'); end if;
  delete from gift_checks where at < now() - interval '2 days';
  if length(v_code) < 12 then return jsonb_build_object('error', 'Type the whole code: 12 letters and numbers.'); end if;
  select * into g from gift_cards where business_id = b and gift_cards.code = v_code and not deleted;
  hit := found;
  insert into gift_checks (business_id, who, ok) values (b, v_who, hit);
  if not hit then return jsonb_build_object('error', 'No gift card with this code. Check each letter and number.'); end if;
  select coalesce(sum(amount), 0) into used from gift_card_uses where card_id = g.id and not void and not deleted;
  st := case when g.status = 'cancelled' then 'cancelled' when g.status = 'blocked' then 'stopped'
             when g.expires is not null and g.expires < current_date then 'expired' when g.value - used < 0.005 then 'used' else 'active' end;
  return jsonb_build_object('value', g.value, 'currency', g.currency, 'left', greatest(0, round(g.value - used, 2)), 'expires', g.expires,
    'status', st, 'last4', right(g.code, 4), 'sold', g.sold_at::date);
end $$;

revoke all on function gift_page(uuid), gift_balance(uuid, text) from public;
grant execute on function gift_page(uuid), gift_balance(uuid, text) to anon, authenticated;

select 'Points and balance page done' as result;

-- ===================== parts/27-plans-and-addons.sql =====================
-- Part 27: what each plan includes, and paid add-ons (December 2026). Safe to run again.
-- Each plan (Starter, Business, Pro) has a list of parts it includes and a number of tills/phones (devices).
-- Add-ons are extra parts (or extra devices) a client pays for on top of their plan.
-- The product owner changes all of it in the console (Prices and rules → Plans and add-ons).
-- A free trial includes everything in Pro. Clients can never give themselves a plan, an add-on or more devices.

alter table platform_settings
  add column if not exists plans jsonb not null default $j${
    "Starter":  {"devices": 1,  "features": ["tables","kitchen","bar","rooms","credit","barcode","expiry","rx","variants","cartons","tabs","happyhour","serials","repairs","agent","measure","production","rentals","church","appointments"]},
    "Business": {"devices": 3,  "features": ["tables","kitchen","bar","rooms","credit","barcode","expiry","rx","variants","cartons","tabs","happyhour","serials","repairs","agent","measure","production","rentals","church","appointments",
                                             "books","invoices","points","giftcards","layaway","tailoring","wholesale","empties","nightcount","gate","delivery","distributors","commission"]},
    "Pro":      {"devices": 10, "features": ["tables","kitchen","bar","rooms","credit","barcode","expiry","rx","variants","cartons","tabs","happyhour","serials","repairs","agent","measure","production","rentals","church","appointments",
                                             "books","invoices","points","giftcards","layaway","tailoring","wholesale","empties","nightcount","gate","delivery","distributors","commission",
                                             "online","rewards","insurance","events"]}
  }$j$::jsonb,
  add column if not exists addons jsonb not null default $j$[
    {"key":"device",     "label":"Extra till or phone",                "price":3, "devices":1, "qty":true, "features":[], "on":true},
    {"key":"books",      "label":"Books and taxes",                    "price":5, "features":["books"], "on":true},
    {"key":"giftpoints", "label":"Gift cards and loyalty points",      "price":5, "features":["giftcards","points"], "on":true},
    {"key":"invoices",   "label":"Quotes and invoices",                "price":3, "features":["invoices"], "on":true},
    {"key":"trade",      "label":"Wholesale, deliveries and distributors", "price":4, "features":["wholesale","delivery","distributors"], "on":true},
    {"key":"barcontrol", "label":"Bar control: night count, crates, gate", "price":4, "features":["nightcount","empties","gate"], "on":true},
    {"key":"keepsew",    "label":"Keep-it-for-me and tailoring",       "price":3, "features":["layaway","tailoring"], "on":true},
    {"key":"commission", "label":"Staff commission",                   "price":3, "features":["commission"], "on":true},
    {"key":"online",     "label":"Online orders and bookings",         "price":8, "features":["online"], "on":true},
    {"key":"rewards",    "label":"Rewards club",                       "price":4, "features":["rewards"], "on":true},
    {"key":"insurance",  "label":"Insurance claims",                   "price":8, "features":["insurance"], "on":true},
    {"key":"events",     "label":"Events and catering",                "price":5, "features":["events"], "on":true}
  ]$j$::jsonb;

-- Each client's add-ons: {"books": 1, "device": 2} (key → how many; most add-ons are 1).
alter table businesses add column if not exists addons jsonb not null default '{}'::jsonb;
-- Add-ons the product owner gives free (a gift): {"device": 1}. They are always in addons too, and never charged.
alter table businesses add column if not exists gift_addons jsonb not null default '{}'::jsonb;

-- Only the product owner can change a client's add-ons (the main guard already covers plan and licence).
create or replace function guard_business_addons() returns trigger language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon') and not is_admin() and (new.addons is distinct from old.addons or new.gift_addons is distinct from old.gift_addons) then
    raise exception 'Only % can change the business type, parts, plan or licence', 'the product owner';
  end if;
  return new;
end $$;
drop trigger if exists businesses_guard_addons on businesses;
create trigger businesses_guard_addons before update on businesses for each row execute function guard_business_addons();

-- Keep only add-ons that exist and are offered; how many must be a whole number (1 for most add-ons).
create or replace function clean_addons(p jsonb) returns jsonb language sql stable security definer set search_path = public as $$
  with x as (select a->>'key' k, coalesce((a->>'qty')::boolean, false) q, p->>(a->>'key') v
             from platform_settings s, jsonb_array_elements(s.addons) a
             where s.id = 1 and jsonb_typeof(p) = 'object' and p ? (a->>'key'))
  select coalesce(jsonb_object_agg(k, case when q then least(floor(v::numeric)::int, 50) else 1 end), '{}'::jsonb)
  from x where case when q then coalesce(v, '') ~ '^[0-9]+(\.[0-9]+)?$' and v::numeric >= 1 else coalesce(v, '') not in ('', '0', 'false') end
$$;

-- What is left to pay for after the gifts: {"device": 3} less a gift of {"device": 1} = {"device": 2}.
create or replace function addons_minus(p jsonb, g jsonb) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(k, (clean_addons(p)->>k)::int - coalesce((clean_addons(g)->>k)::int, 0)), '{}'::jsonb)
  from jsonb_object_keys(clean_addons(p)) k where (clean_addons(p)->>k)::int > coalesce((clean_addons(g)->>k)::int, 0)
$$;
-- Add-ons wanted plus gifts (the bigger number of each).
create or replace function addons_plus(p jsonb, g jsonb) returns jsonb language sql stable security definer set search_path = public as $$
  select clean_addons(coalesce(jsonb_object_agg(k, greatest(coalesce((clean_addons(p)->>k)::int, 0), coalesce((clean_addons(g)->>k)::int, 0))), '{}'::jsonb))
  from (select jsonb_object_keys(clean_addons(p)) k union select jsonb_object_keys(clean_addons(g))) x
$$;

-- US$ a month for a set of add-ons, before any discount.
create or replace function addons_month(p jsonb) returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum((a->>'price')::numeric * (clean_addons(p)->>(a->>'key'))::int), 0)
  from platform_settings s, jsonb_array_elements(s.addons) a where s.id = 1 and clean_addons(p) ? (a->>'key')
$$;

-- Price of one renewal with add-ons: (plan + add-ons) a month, x 10 for a year, less the client's discount.
create or replace function licence_quote(b_id uuid, p_plan text, p_billing text, p_addons jsonb) returns numeric language sql stable security definer set search_path = public as $$
  select round((((select (prices->>p_plan)::numeric from platform_settings where id = 1) + addons_month(addons_minus(p_addons, (select gift_addons from businesses where id = b_id)))) * case when p_billing = 'annual' then 10 else 1 end)
    * (100 - (licence_discount(b_id)->>'pct')::numeric) / 100, 2)
$$;

-- Adding add-ons in the middle of a paid period: pay only for the days left, at the plan's billing rate.
create or replace function addon_quote(b_id uuid, p_addons jsonb) returns jsonb language sql stable security definer set search_path = public as $$
  with b as (select * from businesses where id = b_id), d as (select greatest((select licence_until from b) - current_date, 0) as days)
  select jsonb_build_object('days', (select days from d),
    'amount', round(addons_month(p_addons) * case when (select billing from b) = 'annual' then 10.0 / 12 else 1 end
      * (select days from d) / 30.0 * (100 - (licence_discount(b_id)->>'pct')::numeric) / 100, 2))
$$;

-- How many tills/phones a client may set up: its plan's number plus extra devices it bought.
-- Free trial: the same as Pro. A plan with no number (null) has no limit.
create or replace function device_limit(b_id uuid) returns int language sql stable security definer set search_path = public as $$
  with b as (select * from businesses where id = b_id), s as (select * from platform_settings where id = 1),
  p as (select case when (select plan from b) is null or (select plan from b) = 'Trial' or not ((select plans from s) ? (select plan from b)) then (select plans->'Pro' from s)
                    else (select plans->(select plan from b) from s) end as j)
  select case when (select j->>'devices' from p) is null then null
    else (select (j->>'devices')::int from p) + coalesce((select sum(coalesce((a->>'devices')::int, 0) * (clean_addons((select addons from b))->>(a->>'key'))::int)
         from s, jsonb_array_elements(s.addons) a where clean_addons((select addons from b)) ? (a->>'key')), 0)::int end
$$;
revoke all on function clean_addons(jsonb), addons_minus(jsonb, jsonb), addons_plus(jsonb, jsonb), addons_month(jsonb), licence_quote(uuid, text, text, jsonb), addon_quote(uuid, jsonb), device_limit(uuid) from public, anon, authenticated;

-- A new till or phone cannot be set up once the plan's devices are all used (remove an old one, or buy an extra device).
create or replace function check_device_limit() returns trigger language plpgsql set search_path = public as $$
declare lim int; used int;
begin
  if current_user not in ('authenticated', 'anon') or new.deleted then return new; end if;
  if tg_op = 'UPDATE' and not (old.deleted and not new.deleted) then return new; end if;
  -- an upload of a device that already exists (insert … on conflict) is not a new device
  if tg_op = 'INSERT' and exists (select 1 from devices where id = new.id) then return new; end if;
  lim := device_limit(new.business_id);
  if lim is null then return new; end if;
  select count(*) into used from devices where business_id = new.business_id and not deleted and id <> new.id;
  if used >= lim then
    raise exception 'Your plan allows % till%/phone%. Remove an old device in Settings → Device & sync, or add an extra device on the Licence page.', lim, case when lim = 1 then '' else 's' end, case when lim = 1 then '' else 's' end;
  end if;
  return new;
end $$;
-- runs with the caller's rights, so device_limit (security definer) is needed for the plan; it only returns a number
grant execute on function device_limit(uuid) to authenticated;
drop trigger if exists devices_limit on devices;
create trigger devices_limit before insert or update on devices for each row execute function check_device_limit();

-- ---------- payments: renewals now carry add-ons; "addon" payments add them mid-period ----------
alter table licence_payments add column if not exists addons jsonb;
alter table licence_payments drop constraint if exists licence_payments_kind_check;
alter table licence_payments add constraint licence_payments_kind_check check (kind in ('renewal', 'referral', 'manual', 'addon'));

-- What the client app needs (same as part 22, plus plans, add-ons and devices).
create or replace function licence_info() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare b businesses; s platform_settings;
begin
  select * into b from businesses where id = my_business(); if b.id is null then return null; end if;
  select * into s from platform_settings where id = 1;
  return jsonb_build_object('state', licence_state(b), 'plan', b.plan, 'billing', b.billing, 'until', b.licence_until,
    'grace_days', s.grace_days, 'remind_days', s.remind_days, 'trial_days', s.trial_days, 'discount', licence_discount(b.id),
    'prices', (select jsonb_object_agg(k, jsonb_build_object('base', v::numeric, 'monthly', licence_price(b.id, k, 'monthly'), 'annual', licence_price(b.id, k, 'annual')))
               from jsonb_each_text(s.prices) e(k, v)),
    'plans', s.plans, 'addons', (select coalesce(jsonb_agg(a), '[]'::jsonb) from jsonb_array_elements(s.addons) a where coalesce((a->>'on')::boolean, true) or b.addons ? (a->>'key')),
    'my_addons', clean_addons(b.addons), 'gift_addons', clean_addons(b.gift_addons), 'addons_month', addons_month(addons_minus(b.addons, b.gift_addons)), 'devices', device_limit(b.id),
    'devices_used', (select count(*) from devices d where d.business_id = b.id and not d.deleted),
    'addon_days', greatest(coalesce(b.licence_until, current_date) - current_date, 0),
    'orange', s.orange_number, 'mtn', s.mtn_number, 'pay_name', s.pay_name, 'support', s.support_phone,
    'founding', b.founding, 'ref_code', b.ref_code, 'referral_months', s.referral_months,
    'payments', coalesce((select jsonb_agg(to_jsonb(p) - 'created_by' order by p.created_at desc) from (select * from licence_payments where business_id = b.id order by created_at desc limit 12) p), '[]'::jsonb));
end $$;

-- Renewal, now with the add-ons the client wants for the next period (they replace the old ones when confirmed).
drop function if exists request_renewal(text, text, text, text, text);
create or replace function request_renewal(p_plan text, p_billing text, p_method text, p_ref text, p_phone text, p_addons jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare b uuid := my_business(); amt numeric; row licence_payments; ad jsonb;
begin
  if b is null then raise exception 'Sign in first'; end if;
  if p_billing not in ('monthly', 'annual') then raise exception 'Choose monthly or yearly'; end if;
  if not exists (select 1 from platform_settings, jsonb_object_keys(prices) k where k = p_plan) then raise exception 'Choose a plan'; end if;
  if p_method not in ('Orange Money', 'MTN MoMo') then raise exception 'Pay with Orange Money or MTN MoMo'; end if;
  if length(trim(coalesce(p_ref, ''))) < 5 then raise exception 'Enter the transaction ID from the payment message'; end if;
  if exists (select 1 from licence_payments where lower(ref) = lower(trim(p_ref)) and status <> 'rejected') then raise exception 'That transaction ID was already used'; end if;
  if (select count(*) from licence_payments where business_id = b and status = 'pending') >= 3 then raise exception 'You already have payments waiting. Please wait for them to be confirmed.'; end if;
  -- old app versions send no add-ons: keep the ones the client has
  ad := clean_addons(coalesce(p_addons, (select addons from businesses where id = b)));
  amt := licence_quote(b, p_plan, p_billing, ad);
  insert into licence_payments (business_id, kind, plan, billing, months, amount_usd, discount_pct, method, ref, payer_phone, addons)
  values (b, 'renewal', p_plan, p_billing, case when p_billing = 'annual' then 12 else 1 end, amt, (licence_discount(b)->>'pct')::numeric, p_method, trim(p_ref), nullif(trim(coalesce(p_phone, '')), ''), ad)
  returning * into row;
  return to_jsonb(row) - 'created_by';
end $$;

-- Add-ons in the middle of a paid period: pay for the days left; the licence end date does not change.
create or replace function request_addon(p_addons jsonb, p_method text, p_ref text, p_phone text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare b businesses; ad jsonb; q jsonb; row licence_payments; st text;
begin
  select * into b from businesses where id = my_business();
  if b.id is null then raise exception 'Sign in first'; end if;
  st := licence_state(b);
  if st = 'trial' then raise exception 'Your free trial already includes everything. Choose add-ons when you pay for your plan.'; end if;
  if st <> 'paid' or b.licence_until is null then raise exception 'Renew your licence first, and choose the add-on with it.'; end if;
  ad := clean_addons(p_addons);
  if ad = '{}'::jsonb then raise exception 'Choose an add-on'; end if;
  q := addon_quote(b.id, ad);
  if (q->>'days')::int < 1 or (q->>'amount')::numeric <= 0 then raise exception 'Your licence ends today. Renew it and choose the add-on with it.'; end if;
  if p_method not in ('Orange Money', 'MTN MoMo') then raise exception 'Pay with Orange Money or MTN MoMo'; end if;
  if length(trim(coalesce(p_ref, ''))) < 5 then raise exception 'Enter the transaction ID from the payment message'; end if;
  if exists (select 1 from licence_payments where lower(ref) = lower(trim(p_ref)) and status <> 'rejected') then raise exception 'That transaction ID was already used'; end if;
  if (select count(*) from licence_payments where business_id = b.id and status = 'pending') >= 3 then raise exception 'You already have payments waiting. Please wait for them to be confirmed.'; end if;
  insert into licence_payments (business_id, kind, plan, billing, months, amount_usd, discount_pct, method, ref, payer_phone, addons, note)
  values (b.id, 'addon', b.plan, b.billing, 0, (q->>'amount')::numeric, (licence_discount(b.id)->>'pct')::numeric, p_method, trim(p_ref), nullif(trim(coalesce(p_phone, '')), ''), ad,
          'For the ' || (q->>'days') || ' days left')
  returning * into row;
  return to_jsonb(row) - 'created_by';
end $$;

-- Confirming: a renewal sets the plan and its add-ons and extends the licence; an add-on payment adds to what the client has.
create or replace function admin_confirm_payment(p_id uuid) returns date language plpgsql security definer set search_path = public as $$
declare p licence_payments; d date; b businesses; first boolean; s platform_settings; rd date; cur jsonb; k text;
begin
  perform admin_check();
  select * into p from licence_payments where id = p_id for update;
  if p.id is null then raise exception 'No such payment'; end if;
  if p.status <> 'pending' then raise exception 'This payment was already %', p.status; end if;
  select * into s from platform_settings where id = 1;
  if p.kind = 'addon' then
    select addons into cur from businesses where id = p.business_id;
    for k in select jsonb_object_keys(p.addons) loop
      cur := cur || jsonb_build_object(k, case when exists (select 1 from jsonb_array_elements(s.addons) a where a->>'key' = k and coalesce((a->>'qty')::boolean, false))
                                          then coalesce((cur->>k)::int, 0) + (p.addons->>k)::int else 1 end);
    end loop;
    update businesses set addons = clean_addons(cur) where id = p.business_id returning licence_until into d;
    update licence_payments set status = 'confirmed', decided_at = now(), until_after = d where id = p_id;
    return d;
  end if;
  first := not exists (select 1 from licence_payments where business_id = p.business_id and kind = 'renewal' and status = 'confirmed');
  update businesses set plan = coalesce(p.plan, plan), billing = coalesce(p.billing, billing),
    addons = case when p.addons is not null then addons_plus(p.addons, gift_addons) else addons end where id = p.business_id;
  d := add_licence_months(p.business_id, p.months);
  update licence_payments set status = 'confirmed', decided_at = now(), until_after = d where id = p_id;
  select * into b from businesses where id = p.business_id;
  if first and b.referred_by is not null and s.referral_months > 0 then
    rd := add_licence_months(b.referred_by, s.referral_months);
    insert into licence_payments (business_id, kind, months, status, note, decided_at, until_after)
    values (b.referred_by, 'referral', s.referral_months, 'confirmed', 'Free for bringing ' || b.name, now(), rd);
  end if;
  return d;
end $$;

-- The product owner saves plans and add-ons (with the other prices and rules).
create or replace function admin_save_plans(p_plans jsonb, p_addons jsonb) returns void language plpgsql security definer set search_path = public as $$
begin
  perform admin_check();
  if jsonb_typeof(p_plans) <> 'object' or jsonb_typeof(p_addons) <> 'array' then raise exception 'Plans or add-ons are not in the right shape'; end if;
  if exists (select 1 from jsonb_each(p_plans) e where jsonb_typeof(e.value->'features') <> 'array'
             or (e.value ? 'devices' and e.value->'devices' <> 'null'::jsonb and coalesce((e.value->>'devices')::int, 0) < 1)) then
    raise exception 'Each plan needs its list of parts and at least 1 device (or no limit)';
  end if;
  if exists (select 1 from jsonb_array_elements(p_addons) a where coalesce(a->>'key', '') = '' or coalesce(trim(a->>'label'), '') = '' or coalesce((a->>'price')::numeric, -1) < 0) then
    raise exception 'Each add-on needs a name and a price';
  end if;
  if (select count(distinct a->>'key') from jsonb_array_elements(p_addons) a) <> jsonb_array_length(p_addons) then raise exception 'Two add-ons have the same key'; end if;
  update platform_settings set plans = p_plans, addons = p_addons, updated_at = now() where id = 1;
end $$;

-- The product owner gives or removes add-ons by hand (for example a free extra till for a good client).
-- Gifts (p_gifts) are free for as long as the product owner leaves them; renewals never charge for them.
drop function if exists admin_set_addons(uuid, jsonb);
create or replace function admin_set_addons(p_id uuid, p_addons jsonb, p_gifts jsonb default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare g jsonb; ad jsonb;
begin
  perform admin_check();
  g := case when p_gifts is null then (select gift_addons from businesses where id = p_id) else clean_addons(p_gifts) end;
  ad := addons_plus(p_addons, g);
  update businesses set addons = ad, gift_addons = clean_addons(g) where id = p_id;
  if not found then raise exception 'No such client'; end if;
  return ad;
end $$;

-- Console list: as part 24, plus add-ons, devices and the monthly price with add-ons.
create or replace function admin_list_clients() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform admin_check();
  return coalesce((select jsonb_agg(x order by x->>'name') from (
    select jsonb_build_object(
      'id', b.id, 'name', b.name, 'type', b.type, 'modules', b.modules, 'plan', b.plan, 'billing', b.billing,
      'licence_until', b.licence_until, 'status', b.status, 'owner_email', b.owner_email, 'contact_phone', b.contact_phone,
      'notes', (select n.notes from client_notes n where n.business_id = b.id), 'created_at', b.created_at, 'state', licence_state(b), 'founding', b.founding, 'ref_code', b.ref_code,
      'referred_by', (select r.ref_code from businesses r where r.id = b.referred_by), 'discount', licence_discount(b.id),
      'price_monthly', case when b.plan is not null and b.plan <> 'Trial' and (select prices ? b.plan from platform_settings where id = 1) then licence_quote(b.id, b.plan, 'monthly', b.addons) end,
      'addons', clean_addons(b.addons), 'gift_addons', clean_addons(b.gift_addons), 'devices', device_limit(b.id), 'devices_used', (select count(*) from devices d where d.business_id = b.id and not d.deleted),
      'pending', (select count(*) from licence_payments p where p.business_id = b.id and p.status = 'pending'),
      'logins', (select count(*) from members m where m.business_id = b.id),
      'owner_joined', exists (select 1 from members m where m.business_id = b.id and m.role = 'owner'),
      'last_used', (select max(a.at) from activity_log a where a.business_id = b.id)) as x
    from businesses b) s), '[]'::jsonb);
end $$;

revoke all on function licence_info(), request_renewal(text, text, text, text, text, jsonb), request_addon(jsonb, text, text, text), admin_confirm_payment(uuid),
  admin_save_plans(jsonb, jsonb), admin_set_addons(uuid, jsonb, jsonb), admin_list_clients() from public, anon;
grant execute on function licence_info(), request_renewal(text, text, text, text, text, jsonb), request_addon(jsonb, text, text, text), admin_confirm_payment(uuid),
  admin_save_plans(jsonb, jsonb), admin_set_addons(uuid, jsonb, jsonb), admin_list_clients() to authenticated;

select 'Part 27 done' as result;

-- ===================== parts/28-owner-tools.sql =====================
-- Part 28: owner tools (December 2026). Safe to run again.
--  * Owner watch: a part ("watch") that shows cancelled sales, removed items, discounts, money given back,
--    short tills and other risky actions by staff. In the Business and Pro plans, and an add-on for Starter.
--  * A photo of the receipt for money paid out of the drawer (expenses.photo, a small JPEG picture).
--  * When a customer who owes was last reminded on WhatsApp (customers.reminded_at).

alter table expenses add column if not exists photo text;
alter table customers add column if not exists reminded_at timestamptz;

-- Put "watch" into the Business and Pro plans (only if the product owner has not already placed it).
update platform_settings s set plans = (
  select jsonb_object_agg(k, case when k in ('Business', 'Pro') and not (v->'features') ? 'watch'
                                  then jsonb_set(v, '{features}', (v->'features') || '["watch"]'::jsonb) else v end)
  from jsonb_each(s.plans) e(k, v))
where s.id = 1 and not exists (select 1 from jsonb_each(s.plans) e(k, v) where (v->'features') ? 'watch');

-- Offer it as an add-on (US$3 a month) for Starter, unless the product owner already has one with that key.
update platform_settings set addons = addons || '[{"key":"watch","label":"Owner watch: theft and void alerts","price":3,"features":["watch"],"on":true}]'::jsonb
where id = 1 and not exists (select 1 from jsonb_array_elements(addons) a where a->>'key' = 'watch');

-- ===================== parts/29-my-businesses.sql =====================
-- Part 29: one owner, many businesses (December 2026). Safe to run again.
-- An owner login belongs to one business (members), the one its devices work in. An owner can own more:
-- owner_links lists the others. The product owner adds a new business with the same owner email, and it is
-- linked at once (or when the owner first signs in). "All my businesses" shows each one's day at a glance.
-- An owner only sees businesses whose owner email is still theirs: if the product owner changes it, the link stops.

create table if not exists owner_links (
  user_id     uuid not null,
  business_id uuid not null references businesses(id),
  created_at  timestamptz not null default now(),
  primary key (user_id, business_id)
);
alter table owner_links enable row level security;
revoke all on owner_links from anon, authenticated;

-- The businesses this login owns: its own one, and linked ones whose owner email is this login's email.
create or replace function my_owned() returns setof uuid language sql stable security definer set search_path = public as $$
  select m.business_id from members m where m.user_id = auth.uid() and m.role = 'owner'
  union
  select l.business_id from owner_links l join businesses b on b.id = l.business_id join auth.users u on u.id = l.user_id
   where l.user_id = auth.uid() and lower(b.owner_email) = lower(u.email)
     and exists (select 1 from members m where m.user_id = auth.uid() and m.role = 'owner')
$$;

-- One business's day at a glance (US$ unless it says L$). Only called by my_businesses().
create or replace function biz_glance(bid uuid) returns jsonb language sql stable security definer set search_path = public as $$
  with b as (select * from businesses where id = bid),
  de as (select make_interval(hours => coalesce(nullif((select settings->>'dayEnd' from b), '')::int, 5)) as h),
  d as (select ((now() at time zone 'UTC') - (select h from de))::date as d0),
  r as (select coalesce((select rate from rates where business_id = bid and not deleted order by day desc, updated_at desc limit 1),
                        nullif((select settings->>'rate' from b), '')::numeric, 160) as rate),
  sold as (select ((closed_at at time zone 'UTC') - (select h from de))::date as day, total_usd from orders
           where business_id = bid and not deleted and status = 'paid' and closed_at > now() - interval '40 days'),
  pay as (select * from payments where business_id = bid and not deleted and not void and not old),
  payd as (select * from pay where ((received_at at time zone 'UTC') - (select h from de))::date = (select d0 from d)),
  usdof as (select p.*, case when p.currency = 'LRD' then p.amount / nullif(p.rate, 0) else p.amount end as u from pay p)
  select jsonb_build_object(
    'id', bid, 'name', (select name from b), 'type', (select type from b), 'logo', (select settings->>'logo' from b),
    'colour', (select settings->>'colour' from b), 'day', (select d0 from d), 'rate', (select rate from r),
    'plan', (select plan from b), 'licence_until', (select licence_until from b), 'state', (select licence_state(x) from businesses x where x.id = bid),
    'sales_today', coalesce((select sum(total_usd) from sold where day = (select d0 from d)), 0),
    'bills_today', (select count(*) from sold where day = (select d0 from d)),
    'sales_yesterday', coalesce((select sum(total_usd) from sold where day = (select d0 from d) - 1), 0),
    'week', (select jsonb_agg(coalesce((select sum(total_usd) from sold where day = g::date), 0) order by g)
             from generate_series((select d0 from d) - 6, (select d0 from d), interval '1 day') g),
    'month', coalesce((select sum(total_usd) from sold where day >= date_trunc('month', (select d0 from d))::date), 0),
    'money', coalesce((select jsonb_object_agg(method, x) from (select method, jsonb_build_object('USD', sum(amount) filter (where currency = 'USD'), 'LRD', sum(amount) filter (where currency = 'LRD')) x
             from payd where method in ('Cash', 'Orange Money', 'MTN MoMo', 'Bank transfer', 'Card') group by method) m), '{}'::jsonb),
    'money_in', coalesce((select sum(case when currency = 'LRD' then amount / nullif(rate, 0) else amount end) from payd where method in ('Cash', 'Orange Money', 'MTN MoMo', 'Bank transfer', 'Card')), 0),
    'expenses', coalesce((select sum(case when currency = 'LRD' then amount / (select rate from r) else amount end) from expenses
             where business_id = bid and not deleted and day = (select d0 from d) and coalesce(paid_from, 'drawer') = 'drawer'), 0),
    'owed', greatest(0, coalesce((select sum(case when method = 'Account' then u else -u end) from usdof where method = 'Account' or (customer_id is not null and order_id is null)), 0)),
    'low', (select count(*) from stock_items s where s.business_id = bid and not s.deleted and s.active and s.reorder_level > 0
             and coalesce((select sum(case when m.kind in ('sale', 'waste', 'make') then -m.qty else m.qty end) from stock_moves m where m.stock_item_id = s.id and not m.deleted), 0) <= s.reorder_level),
    'to_check', (select count(*) from activity_log a where a.business_id = bid and not a.deleted
             and ((a.at at time zone 'UTC') - (select h from de))::date = (select d0 from d)
             and a.action in ('Voided a sale', 'Gave money back', 'Gave money back on an exchange', 'Removed an expense', 'Reopened a closed day')),
    'last_sale', (select max(closed_at) from orders where business_id = bid and status = 'paid' and not deleted),
    'open_bills', (select count(*) from orders where business_id = bid and status = 'open' and not deleted))
$$;
revoke all on function biz_glance(uuid), my_owned() from public, anon, authenticated;

-- "All my businesses": each business this owner owns, today at a glance. Also links any business the product
-- owner added for this owner's email before the owner had a login (those invites wait unused).
create or replace function my_businesses() returns jsonb language plpgsql security definer set search_path = public as $$
declare me text; inv invites;
begin
  if auth.uid() is null or my_role() is distinct from 'owner' then return '[]'::jsonb; end if;
  select email into me from auth.users where id = auth.uid();
  for inv in select * from invites i where lower(i.email) = lower(me) and i.role = 'owner' and i.used_at is null loop
    insert into owner_links (user_id, business_id) values (auth.uid(), inv.business_id) on conflict do nothing;
    update invites set used_at = now() where id = inv.id;
  end loop;
  return coalesce((select jsonb_agg(biz_glance(o) || jsonb_build_object('here', o = my_business()) order by (o <> my_business()), (select name from businesses where id = o))
                   from my_owned() o), '[]'::jsonb);
end $$;
revoke all on function my_businesses() from public, anon;
grant execute on function my_businesses() to authenticated;

-- The product owner can add another business for an owner who already has one (same email).
create or replace function admin_create_client(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare own uuid; b uuid; em text := lower(trim(coalesce(p->>'owner_email', ''))); s platform_settings; ref uuid;
begin
  perform admin_check();
  select * into s from platform_settings where id = 1;
  if coalesce(trim(p->>'name'), '') = '' then raise exception 'Enter the business name'; end if;
  if em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter the owner''s email'; end if;
  -- An owner who already has a business can own more (one login sees them all). A till login cannot.
  if exists (select 1 from members m join auth.users u on u.id = m.user_id where lower(u.email) = em and m.role <> 'owner') then
    raise exception 'That email is used to sign in a till or phone. Use the owner''s own email.';
  end if;
  select m.user_id into own from members m join auth.users u on u.id = m.user_id where lower(u.email) = em and m.role = 'owner';
  if coalesce(trim(p->>'referred_by'), '') <> '' then
    select id into ref from businesses where ref_code = upper(trim(p->>'referred_by'));
    if ref is null then raise exception 'No client has the referral code %', upper(trim(p->>'referred_by')); end if;
  end if;
  insert into businesses (name, type, modules, plan, billing, licence_until, status, owner_email, contact_phone, notes, founding, referred_by)
  values (trim(p->>'name'), coalesce(nullif(p->>'type', ''), 'shop'), coalesce(p->'modules', '{}'::jsonb),
          coalesce(nullif(p->>'plan', ''), 'Trial'), coalesce(nullif(p->>'billing', ''), 'monthly'),
          coalesce(nullif(p->>'licence_until', '')::date, current_date + s.trial_days), 'active', em, nullif(p->>'contact_phone', ''), nullif(p->>'notes', ''),
          case when p ? 'founding' then (p->>'founding')::boolean else (select count(*) from businesses where founding) < s.founding_limit end, ref)
  returning id into b;
  if own is not null then
    insert into owner_links (user_id, business_id) values (own, b) on conflict do nothing;      -- already has a login: linked at once
  else
    insert into invites (business_id, email, role) values (b, em, 'owner');
  end if;
  return b;
end $$;

-- The console shows an owner as joined when their login is linked, and how many businesses that owner has.
create or replace function admin_list_clients() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform admin_check();
  return coalesce((select jsonb_agg(x order by x->>'name') from (
    select jsonb_build_object(
      'id', b.id, 'name', b.name, 'type', b.type, 'modules', b.modules, 'plan', b.plan, 'billing', b.billing,
      'licence_until', b.licence_until, 'status', b.status, 'owner_email', b.owner_email, 'contact_phone', b.contact_phone,
      'notes', (select n.notes from client_notes n where n.business_id = b.id), 'created_at', b.created_at, 'state', licence_state(b), 'founding', b.founding, 'ref_code', b.ref_code,
      'referred_by', (select r.ref_code from businesses r where r.id = b.referred_by), 'discount', licence_discount(b.id),
      'price_monthly', case when b.plan is not null and b.plan <> 'Trial' and (select prices ? b.plan from platform_settings where id = 1) then licence_quote(b.id, b.plan, 'monthly', b.addons) end,
      'addons', clean_addons(b.addons), 'gift_addons', clean_addons(b.gift_addons), 'devices', device_limit(b.id), 'devices_used', (select count(*) from devices d where d.business_id = b.id and not d.deleted),
      'pending', (select count(*) from licence_payments p where p.business_id = b.id and p.status = 'pending'),
      'logins', (select count(*) from members m where m.business_id = b.id),
      'owner_joined', exists (select 1 from members m where m.business_id = b.id and m.role = 'owner') or exists (select 1 from owner_links l where l.business_id = b.id),
      'owner_has', (select count(*) from businesses x where lower(x.owner_email) = lower(b.owner_email)),
      'last_used', (select max(a.at) from activity_log a where a.business_id = b.id)) as x
    from businesses b) s), '[]'::jsonb);
end $$;

revoke all on function admin_create_client(jsonb), admin_list_clients() from public, anon;
grant execute on function admin_create_client(jsonb), admin_list_clients() to authenticated;

select 'Part 29 done' as result;

-- ===================== parts/30-language-country-lite.sql =====================
-- Part 30: languages, countries and tiny data mode (December 2026). Safe to run again.
--  * Each person's own language (staff.lang, e.g. 'en' or 'fr'). The business's country is kept in
--    businesses.settings (country, wallets), so it needs no new column.
--  * sync_changes: ONE small question "which tables changed since my last check?", so a phone
--    downloads only those tables instead of asking every table every 20 seconds. Saves a lot of data.

alter table staff add column if not exists lang text;

-- For each table name given (a list like ["orders", "payments"]), the newest change this business has in it (null when it has none).
-- Runs with the caller's own rights, so row security still decides what it can see.
drop function if exists sync_changes(text[]);
create or replace function sync_changes(p_tables jsonb) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare t text; v timestamptz; out jsonb := '{}'::jsonb; b uuid := my_business();
begin
  if b is null then return out; end if;
  for t in select jsonb_array_elements_text(p_tables) loop
    -- only real business tables (each has business_id and updated_at)
    if exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = t and c.column_name = 'business_id')
       and exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = t and c.column_name = 'updated_at') then
      execute format('select max(updated_at) from %I where business_id = $1', t) into v using b;
      out := out || jsonb_build_object(t, v);
    end if;
  end loop;
  return out;
end $$;
revoke all on function sync_changes(jsonb) from public, anon;
grant execute on function sync_changes(jsonb) to authenticated;

select
  (select count(*) from information_schema.columns where table_name = 'staff' and column_name = 'lang') as staff_lang,
  (select count(*) from pg_proc where proname = 'sync_changes') as sync_changes;

-- ===================== parts/31-launch-tools.sql =====================
-- Part 31: launch tools (December 2026). Safe to run again.
--  * Mobile money check: the owner pastes the Orange Money / MTN MoMo messages from the business phone and the
--    app matches them with the sales (momo_checks keeps each check).
--  * Missing stock: a stock count of many items at once, what was expected and what was found (stock_checks).
--  * Payroll: NASSCORP social security taken out of pay (employee 4%) and paid by the employer (4% + 2%).
--  * Resellers: agents who sign up clients and earn a cut of what those clients pay.

-- ---------- mobile money check ----------
select add_biz_table('momo_checks');
alter table momo_checks add column if not exists day date, add column if not exists day_to date,
  add column if not exists lines jsonb not null default '[]'::jsonb,       -- [{payment_id, status: 'seen' | 'missing', how: 'id' | 'amount' | 'hand'}]
  add column if not exists extra jsonb not null default '[]'::jsonb,       -- money in the messages with no sale: [{amount, currency, ref, text}]
  add column if not exists seen int not null default 0, add column if not exists missing int not null default 0,
  add column if not exists missing_usd numeric not null default 0,
  add column if not exists by_name text, add column if not exists at timestamptz;

-- ---------- stock checks (count many items, see what is missing) ----------
select add_biz_table('stock_checks');
alter table stock_checks add column if not exists day date,
  add column if not exists lines jsonb not null default '[]'::jsonb,       -- [{stock_item_id, name, unit, expected, counted, diff, cost_usd}]
  add column if not exists missing_usd numeric not null default 0, add column if not exists extra_usd numeric not null default 0,
  add column if not exists by_name text, add column if not exists at timestamptz, add column if not exists note text;

-- ---------- payroll: NASSCORP ----------
alter table payroll add column if not exists nass numeric not null default 0,      -- taken out of the worker's pay
                    add column if not exists nass_er numeric not null default 0;   -- paid by the employer on top

-- ---------- resellers ----------
create table if not exists resellers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique,                          -- their login, linked the first time they sign in with this email
  email text not null,
  name text not null,
  phone text,
  code text not null,                           -- short code clients can give, e.g. AG-MOSES
  pct numeric not null default 20 check (pct >= 0 and pct <= 100),   -- their cut of what their clients pay, %
  months int check (months is null or months > 0),                   -- cut only for a client's first N months (empty = always)
  pay_to text,                                  -- where the product owner sends their money (Orange / MTN number)
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists resellers_email on resellers (lower(email));
create unique index if not exists resellers_code on resellers (upper(code));
alter table resellers enable row level security;          -- no policies: only the functions below read it
revoke all on resellers from anon, authenticated;

alter table businesses add column if not exists reseller_id uuid references resellers(id);
-- Only the product owner (or the reseller function below) sets who brought a client.
create or replace function guard_business_reseller() returns trigger language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon') and not is_admin() and new.reseller_id is distinct from old.reseller_id then
    raise exception 'Only % can change the business type, parts, plan or licence', 'the product owner';
  end if;
  return new;
end $$;
drop trigger if exists businesses_guard_reseller on businesses;
create trigger businesses_guard_reseller before update on businesses for each row execute function guard_business_reseller();

create table if not exists reseller_earnings (
  id uuid primary key default gen_random_uuid(),
  reseller_id uuid not null references resellers(id),
  business_id uuid not null references businesses(id),
  payment_id uuid unique references licence_payments(id),
  paid_usd numeric not null,                    -- what the client paid
  pct numeric not null,
  amount_usd numeric not null,                  -- the reseller's cut
  status text not null default 'owed' check (status in ('owed', 'paid')),
  paid_at timestamptz, paid_ref text,
  created_at timestamptz not null default now()
);
alter table reseller_earnings enable row level security;
revoke all on reseller_earnings from anon, authenticated;

-- A confirmed client payment gives the client's reseller their cut (once per payment).
create or replace function reseller_cut() returns trigger language plpgsql security definer set search_path = public as $$
declare r resellers; b businesses; firstpay timestamptz;
begin
  if new.status <> 'confirmed' or (tg_op = 'UPDATE' and old.status = 'confirmed') or coalesce(new.amount_usd, 0) <= 0 then return new; end if;
  select * into b from businesses where id = new.business_id;
  if b.reseller_id is null then return new; end if;
  select * into r from resellers where id = b.reseller_id;
  if r.id is null or not r.active or r.pct <= 0 then return new; end if;
  if r.months is not null then
    select min(created_at) into firstpay from licence_payments where business_id = b.id and status = 'confirmed' and amount_usd > 0;
    if firstpay is not null and firstpay < now() - make_interval(months => r.months) then return new; end if;
  end if;
  insert into reseller_earnings (reseller_id, business_id, payment_id, paid_usd, pct, amount_usd)
  values (r.id, b.id, new.id, new.amount_usd, r.pct, round(new.amount_usd * r.pct / 100, 2))
  on conflict (payment_id) do nothing;
  return new;
end $$;
drop trigger if exists licence_payments_reseller on licence_payments;
create trigger licence_payments_reseller after insert or update of status on licence_payments for each row execute function reseller_cut();

-- ----- the product owner's side (console) -----
create or replace function admin_save_reseller(p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare rid uuid; em text := lower(trim(coalesce(p->>'email', ''))); cd text := upper(regexp_replace(coalesce(p->>'code', ''), '[^A-Za-z0-9-]', '', 'g'));
begin
  perform admin_check();
  if coalesce(trim(p->>'name'), '') = '' then raise exception 'Enter the reseller''s name'; end if;
  if em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter the reseller''s email'; end if;
  if length(cd) < 3 then raise exception 'Give the reseller a code of at least 3 letters'; end if;
  if coalesce((p->>'pct')::numeric, -1) < 0 or (p->>'pct')::numeric > 100 then raise exception 'The cut must be between 0 and 100%%'; end if;
  if exists (select 1 from members m join auth.users u on u.id = m.user_id where lower(u.email) = em) then
    raise exception 'That email already signs in to a business. Use another email for the reseller.';
  end if;
  if nullif(p->>'id', '') is null then
    insert into resellers (email, name, phone, code, pct, months, pay_to, active)
    values (em, trim(p->>'name'), nullif(trim(p->>'phone'), ''), cd, (p->>'pct')::numeric, nullif(p->>'months', '')::int, nullif(trim(p->>'pay_to'), ''), coalesce((p->>'active')::boolean, true))
    returning id into rid;
  else
    update resellers set email = em, name = trim(p->>'name'), phone = nullif(trim(p->>'phone'), ''), code = cd, pct = (p->>'pct')::numeric,
      months = nullif(p->>'months', '')::int, pay_to = nullif(trim(p->>'pay_to'), ''), active = coalesce((p->>'active')::boolean, true),
      user_id = case when lower(email) = em then user_id end
    where id = (p->>'id')::uuid returning id into rid;
    if rid is null then raise exception 'No such reseller'; end if;
  end if;
  return rid;
exception when unique_violation then raise exception 'Another reseller already has that email or code';
end $$;

create or replace function admin_list_resellers() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform admin_check();
  return coalesce((select jsonb_agg(x order by x->>'name') from (
    select jsonb_build_object('id', r.id, 'name', r.name, 'email', r.email, 'phone', r.phone, 'code', r.code, 'pct', r.pct, 'months', r.months, 'pay_to', r.pay_to,
      'active', r.active, 'joined', r.user_id is not null,
      'clients', (select count(*) from businesses b where b.reseller_id = r.id),
      'paying', (select count(*) from businesses b where b.reseller_id = r.id and b.plan is not null and b.plan <> 'Trial' and licence_state(b) in ('paid', 'grace')),
      'owed', coalesce((select sum(e.amount_usd) from reseller_earnings e where e.reseller_id = r.id and e.status = 'owed'), 0),
      'paid', coalesce((select sum(e.amount_usd) from reseller_earnings e where e.reseller_id = r.id and e.status = 'paid'), 0)) as x
    from resellers r) s), '[]'::jsonb);
end $$;

-- Which reseller brought a client (by code; empty = none).
create or replace function admin_set_reseller(p_id uuid, p_code text) returns text language plpgsql security definer set search_path = public as $$
declare rid uuid;
begin
  perform admin_check();
  if coalesce(trim(p_code), '') <> '' then
    select id into rid from resellers where upper(code) = upper(trim(p_code));
    if rid is null then raise exception 'No reseller has the code %', upper(trim(p_code)); end if;
  end if;
  update businesses set reseller_id = rid where id = p_id;
  if not found then raise exception 'No such client'; end if;
  return (select code from resellers where id = rid);
end $$;

-- The product owner sent the reseller their money: everything owed is marked paid with the transaction ID.
create or replace function admin_pay_reseller(p_id uuid, p_ref text) returns numeric language plpgsql security definer set search_path = public as $$
declare tot numeric;
begin
  perform admin_check();
  if coalesce(trim(p_ref), '') = '' then raise exception 'Enter the transaction ID of the money you sent'; end if;
  with u as (update reseller_earnings set status = 'paid', paid_at = now(), paid_ref = trim(p_ref) where reseller_id = p_id and status = 'owed' returning amount_usd)
  select coalesce(sum(amount_usd), 0) into tot from u;
  return tot;
end $$;

-- ----- the reseller's side (reseller.html) -----
-- The first sign-in with the email the product owner entered links the login. Returns false for anyone else.
create or replace function reseller_claim() returns boolean language plpgsql security definer set search_path = public as $$
declare em text;
begin
  if auth.uid() is null then return false; end if;
  if exists (select 1 from resellers where user_id = auth.uid() and active) then return true; end if;
  select lower(email) into em from auth.users where id = auth.uid();
  update resellers set user_id = auth.uid() where lower(email) = em and user_id is null and active;
  return found;
end $$;
create or replace function my_reseller() returns uuid language sql stable security definer set search_path = public as $$
  select id from resellers where user_id = auth.uid() and active
$$;

-- What a reseller sees: their clients' plan and licence (never sales or records), and their money.
create or replace function reseller_home() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare rid uuid := my_reseller(); r resellers; s platform_settings;
begin
  if rid is null then raise exception 'Not a reseller'; end if;
  select * into r from resellers where id = rid;
  select * into s from platform_settings where id = 1;
  return jsonb_build_object(
    'me', jsonb_build_object('name', r.name, 'code', r.code, 'pct', r.pct, 'months', r.months, 'pay_to', r.pay_to, 'email', r.email),
    'prices', s.prices, 'trial_days', s.trial_days, 'support_phone', s.support_phone,
    'clients', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'type', b.type, 'plan', b.plan, 'billing', b.billing,
        'licence_until', b.licence_until, 'state', licence_state(b), 'status', b.status, 'phone', b.contact_phone, 'owner_email', b.owner_email, 'created_at', b.created_at,
        'owner_joined', exists (select 1 from members m where m.business_id = b.id and m.role = 'owner') or exists (select 1 from owner_links l where l.business_id = b.id),
        'earned', coalesce((select sum(e.amount_usd) from reseller_earnings e where e.business_id = b.id and e.reseller_id = rid), 0)) order by b.created_at desc)
      from businesses b where b.reseller_id = rid), '[]'::jsonb),
    'earnings', coalesce((select jsonb_agg(jsonb_build_object('business', b.name, 'paid_usd', e.paid_usd, 'pct', e.pct, 'amount_usd', e.amount_usd, 'status', e.status,
        'paid_at', e.paid_at, 'paid_ref', e.paid_ref, 'created_at', e.created_at) order by e.created_at desc)
      from reseller_earnings e join businesses b on b.id = e.business_id where e.reseller_id = rid), '[]'::jsonb));
end $$;

-- A reseller signs up a new client: it starts on the free trial, the owner gets an invitation for their email.
-- At most 10 clients still on trial (never paid) at a time, so the trial cannot be misused.
create or replace function reseller_add_client(p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare rid uuid := my_reseller(); b uuid; em text := lower(trim(coalesce(p->>'owner_email', ''))); s platform_settings; own uuid; tp text := coalesce(nullif(p->>'type', ''), 'shop');
begin
  if rid is null then raise exception 'Not a reseller'; end if;
  select * into s from platform_settings where id = 1;
  if coalesce(trim(p->>'name'), '') = '' then raise exception 'Enter the business name'; end if;
  if em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter the owner''s email'; end if;
  if coalesce(trim(p->>'contact_phone'), '') = '' then raise exception 'Enter the owner''s phone number'; end if;
  if (select count(*) from businesses x where x.reseller_id = rid and coalesce(x.plan, 'Trial') = 'Trial'
      and not exists (select 1 from licence_payments lp where lp.business_id = x.id and lp.status = 'confirmed' and lp.amount_usd > 0)) >= 10 then
    raise exception 'You have 10 clients still on the free trial. When some of them pay, you can add more.';
  end if;
  if exists (select 1 from businesses x where lower(x.owner_email) = em) then
    raise exception 'This owner already has a business with us. Ask the product owner to add another one for them.';
  end if;
  if exists (select 1 from members m join auth.users u on u.id = m.user_id where lower(u.email) = em) then
    raise exception 'That email is already used to sign in to a business.';
  end if;
  insert into businesses (name, type, modules, plan, billing, licence_until, status, owner_email, contact_phone, founding, reseller_id)
  values (trim(p->>'name'), tp, '{}'::jsonb, 'Trial', 'monthly', current_date + s.trial_days, 'active', em, trim(p->>'contact_phone'),
          (select count(*) from businesses where founding) < s.founding_limit, rid)
  returning id into b;
  insert into invites (business_id, email, role) values (b, em, 'owner');
  return b;
end $$;

-- The console's client list also shows the reseller's code.
create or replace function admin_client_resellers() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform admin_check();
  return coalesce((select jsonb_object_agg(b.id, r.code) from businesses b join resellers r on r.id = b.reseller_id), '{}'::jsonb);
end $$;

revoke all on function reseller_cut() from public, anon, authenticated;
revoke all on function admin_save_reseller(jsonb), admin_list_resellers(), admin_set_reseller(uuid, text), admin_pay_reseller(uuid, text), admin_client_resellers(),
  reseller_claim(), my_reseller(), reseller_home(), reseller_add_client(jsonb) from public, anon;
grant execute on function admin_save_reseller(jsonb), admin_list_resellers(), admin_set_reseller(uuid, text), admin_pay_reseller(uuid, text), admin_client_resellers(),
  reseller_claim(), my_reseller(), reseller_home(), reseller_add_client(jsonb) to authenticated;

select 'Part 31 done' as result;

-- ===================== parts/32-clean-names.sql =====================
-- LaaLa · part 32 (December 2026): plain names for "the business itself" and "its events brand" on
-- quotations, invoices and events ('main' and 'events'; older rows said 'cg' and 'bailey').
-- The customer pages (order, book a table, rooms, rewards club, feedback) now get the business's own logo
-- and colour from public_menu, public_rooms and club_info (parts 3, 6 and 7). Safe to run again.

alter table documents alter column brand set default 'main';
alter table events alter column brand set default 'events';
update documents set brand = 'main' where brand = 'cg';
update documents set brand = 'events' where brand = 'bailey';
update events set brand = 'main' where brand = 'cg';
update events set brand = 'events' where brand = 'bailey';

-- the events brand's details move from settings.bailey to settings.events_brand
update businesses set settings = (settings - 'bailey') || jsonb_build_object('events_brand', settings->'bailey')
  where settings ? 'bailey' and not settings ? 'events_brand';
update businesses set settings = settings - 'bailey' where settings ? 'bailey';

-- staff ID numbers all start ST- (cards printed by the older app said CG-)
update staff set staff_no = 'ST-' || substring(staff_no from 4) where staff_no like 'CG-%'
  and not exists (select 1 from staff s2 where s2.business_id = staff.business_id and s2.staff_no = 'ST-' || substring(staff.staff_no from 4));

select 'Part 32 done' as result;

-- ===================== parts/33-console-team.sql =====================
-- Part 33: the console team. Safe to run again.
-- The product owner can invite people to help run LaaLa from the console, each with a role:
--   owner      everything (only the owner changes prices, deletes a business or changes the team)
--   manager    everything except those three
--   payments   confirm or refuse payments, send reminders, see money collected
--   support    add clients, edit their details and notes, send reminders
--   resellers  add resellers and mark them paid
--   viewer     look only (and see money collected)
-- The owner can tick or untick single boxes for one person. Every change is written in console_log
-- with the person's name. Nobody in the team (the owner included) can see a client's sales or records.

-- ---------- the team ----------
alter table platform_admins add column if not exists name text,
  add column if not exists role text not null default 'owner',
  add column if not exists perms jsonb not null default '{}'::jsonb,       -- {"payments": true, "clients": false}: changes from the role
  add column if not exists last_seen timestamptz,
  add column if not exists added_by uuid;
alter table platform_admins drop constraint if exists platform_admins_role_check;
alter table platform_admins add constraint platform_admins_role_check
  check (role in ('owner', 'manager', 'payments', 'support', 'resellers', 'viewer'));

create table if not exists team_invites (
  id         uuid primary key default gen_random_uuid(),
  email      text not null,
  name       text,
  role       text not null check (role in ('manager', 'payments', 'support', 'resellers', 'viewer')),
  perms      jsonb not null default '{}'::jsonb,
  invited_by uuid,
  created_at timestamptz not null default now(),
  used_at    timestamptz
);
create unique index if not exists team_invites_open on team_invites (lower(email)) where used_at is null;
alter table team_invites enable row level security;          -- no policies: only the functions below
revoke all on team_invites from anon, authenticated;

-- Who did what in the console.
create table if not exists console_log (
  id          bigserial primary key,
  at          timestamptz not null default now(),
  user_id     uuid,
  who         text,
  role        text,
  action      text not null,
  detail      text,
  business_id uuid                                           -- no link: the business may be deleted later
);
create index if not exists console_log_at on console_log (at desc);
create index if not exists console_log_biz on console_log (business_id, at desc);
alter table console_log enable row level security;
revoke all on console_log from anon, authenticated;

-- Notes about a client, each with who wrote it (the team sees them; the client never does).
create table if not exists console_notes (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  body        text not null,
  user_id     uuid,
  who         text,
  at          timestamptz not null default now()
);
create index if not exists console_notes_biz on console_notes (business_id, at desc);
alter table console_notes enable row level security;
revoke all on console_notes from anon, authenticated;

-- ---------- what each role can do ----------
-- clients: add clients, edit details and notes · remind: send reminders · payments: confirm or refuse payments
-- licence: plan, parts, add-ons, paid-until date · suspend: suspend or reopen · resellers: resellers and payouts
-- money: see money collected · prices / delete / team: the owner only, never given to anyone else
create or replace function role_perms(p_role text) returns text[] language sql immutable as $$
  select case p_role
    when 'owner'     then array['clients','remind','payments','licence','suspend','resellers','money','prices','delete','team']
    when 'manager'   then array['clients','remind','payments','licence','suspend','resellers','money']
    when 'payments'  then array['remind','payments','money']
    when 'support'   then array['clients','remind']
    when 'resellers' then array['resellers']
    when 'viewer'    then array['money']
    else array[]::text[] end
$$;

create or replace function team_perms(u uuid) returns text[] language sql stable security definer set search_path = public as $$
  select case when a.role = 'owner' then role_perms('owner') else array(
    select k from unnest(array['clients','remind','payments','licence','suspend','resellers','money']) k
    where coalesce((a.perms->>k)::boolean, k = any(role_perms(a.role)))) end
  from platform_admins a where a.user_id = u
$$;

create or replace function is_team() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from platform_admins where user_id = auth.uid())
$$;
create or replace function team_can(p_perm text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(p_perm = any(team_perms(auth.uid())), false)
$$;
-- "The product owner" now means the team's owner. Others on the team are not product owners.
create or replace function is_admin() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from platform_admins where user_id = auth.uid() and role = 'owner')
$$;
-- Every console function starts with this: anyone on the team may look.
create or replace function admin_check() returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not is_team() then raise exception 'Only the LaaLa team can do this'; end if;
end $$;

-- Check a permission and, when an action is named, write it in the log.
create or replace function admin_need(p_perm text, p_action text default null, p_detail text default null, p_biz uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare a platform_admins;
begin
  perform admin_check();
  if not team_can(p_perm) then raise exception 'Your role in the team cannot do this'; end if;
  -- confirming a payment moves a paid-until date; the guard below lets that through for this call only
  if p_perm = 'payments' then perform set_config('laala.via', 'payments', true); end if;
  if p_action is not null then
    select * into a from platform_admins where user_id = auth.uid();
    insert into console_log (user_id, who, role, action, detail, business_id)
    values (a.user_id, coalesce(nullif(a.name, ''), a.email), a.role, p_action, left(p_detail, 500), p_biz);
  end if;
end $$;

-- ---------- every console function now checks the person's role ----------
-- Each function below keeps its body from the earlier parts; only its first check changes from
-- "is on the team" to the permission it needs, and the change is logged. Re-running is safe.
do $$
declare f record; def text;
begin
  for f in select * from (values
    ('admin_create_client(jsonb)',        'clients',   'Added a client',            $x$trim(p->>'name')$x$, 'null'),
    ('admin_update_client(uuid,jsonb)',   'clients',   'Changed a client',          $x$(select bz.name from businesses bz where bz.id = p_id)$x$, 'p_id'),
    ('admin_set_reseller(uuid,text)',     'clients',   'Set who brought a client',  $x$(select bz.name from businesses bz where bz.id = p_id) || ' · ' || coalesce(nullif(upper(trim(p_code)), ''), 'no reseller')$x$, 'p_id'),
    ('admin_set_addons(uuid,jsonb,jsonb)','licence',   'Changed add-ons',           $x$(select bz.name from businesses bz where bz.id = p_id)$x$, 'p_id'),
    ('admin_confirm_payment(uuid)',       'payments',  'Confirmed a payment',       $x$(select bz.name || ' · US$ ' || lpx.amount_usd || coalesce(' · ' || lpx.method, '') || coalesce(' · ID ' || lpx.ref, '') from licence_payments lpx join businesses bz on bz.id = lpx.business_id where lpx.id = p_id)$x$, '(select lpx.business_id from licence_payments lpx where lpx.id = p_id)'),
    ('admin_reject_payment(uuid,text)',   'payments',  'Marked a payment not received', $x$(select bz.name || ' · US$ ' || lpx.amount_usd || coalesce(' · ID ' || lpx.ref, '') from licence_payments lpx join businesses bz on bz.id = lpx.business_id where lpx.id = p_id)$x$, '(select lpx.business_id from licence_payments lpx where lpx.id = p_id)'),
    ('admin_list_payments()',             'money',     null,                        'null', 'null'),
    ('admin_delete_business(uuid,text)',  'delete',    'Deleted a business',        $x$(select bz.name from businesses bz where bz.id = p_id)$x$, 'p_id'),
    ('admin_save_platform(jsonb)',        'prices',    'Changed prices and rules',  'null', 'null'),
    ('admin_save_plans(jsonb,jsonb)',     'prices',    'Changed plans and add-ons', 'null', 'null'),
    ('admin_save_reseller(jsonb)',        'resellers', 'Saved a reseller',          $x$trim(p->>'name')$x$, 'null'),
    ('admin_pay_reseller(uuid,text)',     'resellers', 'Paid a reseller',           $x$(select rx.name from resellers rx where rx.id = p_id) || ' · ID ' || coalesce(p_ref, '')$x$, 'null')
  ) v(sig, perm, act, detail, biz) loop
    def := pg_get_functiondef(f.sig::regprocedure);
    if position('perform admin_check();' in def) = 0 then
      if position('perform admin_need(' in def) > 0 then continue; end if;
      raise exception 'Part 33: % does not start with admin_check()', f.sig;
    end if;
    def := replace(def, 'perform admin_check();',
      format('perform admin_need(%L, %s, %s, %s);', f.perm, coalesce(quote_literal(f.act), 'null'), f.detail, f.biz));
    execute def;
  end loop;
end $$;

-- A team member who cannot change plans or licences cannot do it through any other door either.
create or replace function guard_team_business() returns trigger language plpgsql security definer set search_path = public as $$
declare r platform_admins; s platform_settings;
begin
  select * into r from platform_admins where user_id = auth.uid();
  if r.user_id is null or r.role = 'owner' then return new; end if;
  if tg_op = 'INSERT' then
    if not team_can('licence') then
      select * into s from platform_settings where id = 1;
      if coalesce(new.plan, 'Trial') <> 'Trial' or new.licence_until > current_date + s.trial_days
         or new.addons <> '{}'::jsonb or new.gift_addons <> '{}'::jsonb then
        raise exception 'Your role can add clients on the free trial only';
      end if;
    end if;
    return new;
  end if;
  if not team_can('licence') and coalesce(current_setting('laala.via', true), '') <> 'payments' and (
       new.type is distinct from old.type or new.modules is distinct from old.modules or new.plan is distinct from old.plan
    or new.billing is distinct from old.billing or new.licence_until is distinct from old.licence_until
    or new.founding is distinct from old.founding or new.referred_by is distinct from old.referred_by
    or new.addons is distinct from old.addons or new.gift_addons is distinct from old.gift_addons) then
    raise exception 'Your role cannot change a client''s plan, parts or licence';
  end if;
  if not team_can('suspend') and new.status is distinct from old.status then
    raise exception 'Your role cannot suspend or reopen a client';
  end if;
  return new;
end $$;
drop trigger if exists businesses_guard_team on businesses;
create trigger businesses_guard_team before insert or update on businesses for each row execute function guard_team_business();

-- ---------- signing in to the console ----------
-- Returns who you are in the team, or null. The first person ever becomes the owner;
-- someone the owner invited joins on their first sign-in with that email.
create or replace function console_me() returns jsonb language plpgsql security definer set search_path = public as $$
declare me text; inv team_invites; a platform_admins;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select email into me from auth.users where id = auth.uid();
  if not exists (select 1 from platform_admins) then
    insert into platform_admins (user_id, email, role) values (auth.uid(), me, 'owner');
  elsif not exists (select 1 from platform_admins where user_id = auth.uid()) then
    select * into inv from team_invites where lower(email) = lower(me) and used_at is null order by created_at desc limit 1;
    if inv.id is null then return null; end if;
    insert into platform_admins (user_id, email, name, role, perms, added_by) values (auth.uid(), me, inv.name, inv.role, inv.perms, inv.invited_by);
    update team_invites set used_at = now() where id = inv.id;
    insert into console_log (user_id, who, role, action) values (auth.uid(), coalesce(nullif(inv.name, ''), me), inv.role, 'Joined the team');
  end if;
  update platform_admins set last_seen = now() where user_id = auth.uid() returning * into a;
  return jsonb_build_object('email', a.email, 'name', a.name, 'role', a.role, 'perms', to_jsonb(team_perms(a.user_id)));
end $$;

-- ---------- the owner manages the team ----------
create or replace function admin_team() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform admin_need('team');
  return jsonb_build_object(
    'people', coalesce((select jsonb_agg(jsonb_build_object('user_id', a.user_id, 'email', a.email, 'name', a.name, 'role', a.role, 'perms', a.perms,
        'can', to_jsonb(team_perms(a.user_id)), 'last_seen', a.last_seen, 'since', a.created_at, 'me', a.user_id = auth.uid())
        order by a.role <> 'owner', a.created_at) from platform_admins a), '[]'::jsonb),
    'invites', coalesce((select jsonb_agg(to_jsonb(i) - 'invited_by' order by i.created_at desc) from team_invites i where i.used_at is null), '[]'::jsonb));
end $$;

create or replace function clean_perms(p jsonb) returns jsonb language sql immutable as $$
  select coalesce(jsonb_object_agg(k, (p->>k)::boolean), '{}'::jsonb)
  from jsonb_object_keys(coalesce(p, '{}'::jsonb)) k
  where k in ('clients','remind','payments','licence','suspend','resellers','money') and jsonb_typeof(p->k) = 'boolean'
$$;

create or replace function admin_team_invite(p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare em text := lower(trim(coalesce(p->>'email', ''))); r text := coalesce(p->>'role', ''); i uuid;
begin
  perform admin_need('team', 'Invited a person', trim(coalesce(p->>'name', '')) || ' · ' || em || ' · ' || r);
  if em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter their email'; end if;
  if r not in ('manager', 'payments', 'support', 'resellers', 'viewer') then raise exception 'Choose a role'; end if;
  if exists (select 1 from platform_admins where lower(email) = em) then raise exception 'That person is already on the team'; end if;
  delete from team_invites where lower(email) = em and used_at is null;
  insert into team_invites (email, name, role, perms, invited_by) values (em, nullif(trim(p->>'name'), ''), r, clean_perms(p->'perms'), auth.uid())
  returning id into i;
  return i;
end $$;

create or replace function admin_team_save(p_user uuid, p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare a platform_admins;
begin
  select * into a from platform_admins where user_id = p_user;
  perform admin_need('team', 'Changed a team member', coalesce(nullif(a.name, ''), a.email) || ' · ' || coalesce(p->>'role', a.role));
  if a.user_id is null then raise exception 'No such person'; end if;
  if a.role = 'owner' then
    update platform_admins set name = coalesce(nullif(trim(p->>'name'), ''), name) where user_id = p_user;   -- the owner keeps every power
    return;
  end if;
  if coalesce(p->>'role', a.role) not in ('manager', 'payments', 'support', 'resellers', 'viewer') then raise exception 'Choose a role'; end if;
  update platform_admins set name = coalesce(nullif(trim(p->>'name'), ''), name), role = coalesce(p->>'role', role),
    perms = case when p ? 'perms' then clean_perms(p->'perms') else perms end
  where user_id = p_user;
end $$;

-- Removing a person stops every console call for them at once.
create or replace function admin_team_remove(p_user uuid default null, p_invite uuid default null) returns void language plpgsql security definer set search_path = public as $$
declare a platform_admins;
begin
  select * into a from platform_admins where user_id = p_user;
  perform admin_need('team', case when p_invite is not null then 'Cancelled an invite' else 'Removed a team member' end,
    coalesce(nullif(a.name, ''), a.email, (select email from team_invites where id = p_invite)));
  if p_invite is not null then delete from team_invites where id = p_invite and used_at is null; return; end if;
  if a.user_id is null then raise exception 'No such person'; end if;
  if a.role = 'owner' then raise exception 'The owner cannot be removed'; end if;
  delete from platform_admins where user_id = p_user;
end $$;

-- ---------- who did what ----------
create or replace function admin_log(p_limit int default 100, p_business uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform admin_check();
  return coalesce((select jsonb_agg(to_jsonb(l) - 'user_id' order by l.at desc) from (
    select * from console_log where p_business is null or business_id = p_business order by at desc limit least(greatest(coalesce(p_limit, 100), 1), 500)) l), '[]'::jsonb);
end $$;

-- Reminders go out by WhatsApp from the person's own phone; this writes them in the log.
create or replace function admin_note_action(p_action text, p_biz uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if p_action not in ('Sent a renewal reminder', 'Sent a sign-up reminder') then raise exception 'Unknown action'; end if;
  perform admin_need('remind', p_action, (select name from businesses where id = p_biz), p_biz);
end $$;

-- ---------- notes and history of one client ----------
create or replace function admin_add_note(p_biz uuid, p_body text) returns void language plpgsql security definer set search_path = public as $$
declare a platform_admins;
begin
  perform admin_need('clients', 'Added a note', (select name from businesses where id = p_biz), p_biz);
  if coalesce(trim(p_body), '') = '' then raise exception 'Write the note first'; end if;
  select * into a from platform_admins where user_id = auth.uid();
  insert into console_notes (business_id, body, user_id, who) values (p_biz, left(trim(p_body), 2000), a.user_id, coalesce(nullif(a.name, ''), a.email));
end $$;

create or replace function admin_client(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform admin_check();
  return jsonb_build_object(
    'notes', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'body', n.body, 'who', n.who, 'at', n.at) order by n.at desc) from console_notes n where n.business_id = p_id), '[]'::jsonb),
    'payments', case when team_can('money') then coalesce((select jsonb_agg(to_jsonb(p) - 'created_by' order by p.created_at desc) from licence_payments p where p.business_id = p_id), '[]'::jsonb) end,
    'log', coalesce((select jsonb_agg(to_jsonb(l) - 'user_id' order by l.at desc) from (select * from console_log where business_id = p_id order by at desc limit 50) l), '[]'::jsonb),
    'reminded', (select max(at) from console_log where business_id = p_id and action like 'Sent a % reminder'),
    'others', coalesce((select jsonb_agg(x.name order by x.name) from businesses x, businesses b
      where b.id = p_id and x.id <> b.id and lower(x.owner_email) = lower(b.owner_email)), '[]'::jsonb));
end $$;

-- ---------- money collected by month (last 12 months) ----------
create or replace function admin_income() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform admin_need('money');
  return coalesce((select jsonb_agg(jsonb_build_object('month', m, 'usd', coalesce(t, 0)) order by m) from (
    select to_char(d, 'YYYY-MM') m,
      (select sum(amount_usd) from licence_payments p where p.status = 'confirmed' and to_char(coalesce(p.decided_at, p.created_at), 'YYYY-MM') = to_char(d, 'YYYY-MM')) t
    from generate_series(date_trunc('month', current_date) - interval '11 months', date_trunc('month', current_date), interval '1 month') d) s), '[]'::jsonb);
end $$;

revoke all on function role_perms(text), team_perms(uuid), admin_need(text, text, text, uuid), clean_perms(jsonb) from public, anon, authenticated;
revoke all on function is_team(), team_can(text), console_me(), admin_team(), admin_team_invite(jsonb), admin_team_save(uuid, jsonb),
  admin_team_remove(uuid, uuid), admin_log(int, uuid), admin_note_action(text, uuid), admin_add_note(uuid, text), admin_client(uuid), admin_income() from public, anon;
grant execute on function is_team(), team_can(text), console_me(), admin_team(), admin_team_invite(jsonb), admin_team_save(uuid, jsonb),
  admin_team_remove(uuid, uuid), admin_log(int, uuid), admin_note_action(text, uuid), admin_add_note(uuid, text), admin_client(uuid), admin_income() to authenticated;

select 'Part 33 done' as result;

-- ===================== parts/34-self-signup.sql =====================
-- Part 34: self sign-up (Abel, 13 Dec 2026).
-- Someone who signs in with an email that no business knows can start their own business:
-- it starts on the free trial (platform_settings.trial_days), shows in the console at once marked
-- "Signed up themselves", and the product owner can suspend it like any other client.
-- Their email must be confirmed before they can sign in at all (Supabase "Confirm email" is on).

alter table businesses add column if not exists source text;   -- 'self' = signed up in the app; null = added in the console or by a reseller

create or replace function start_my_business(p jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare me text; s platform_settings; b uuid; tp text := coalesce(nullif(p->>'type', ''), 'shop');
  nm text := trim(coalesce(p->>'name', '')); ph text := trim(coalesce(p->>'phone', ''));
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if exists (select 1 from members where user_id = auth.uid()) then return my_role(); end if;
  select lower(email) into me from auth.users where id = auth.uid();
  if me is null then raise exception 'Sign in first'; end if;
  -- someone the product owner or a reseller already added joins that business instead
  if exists (select 1 from invites i where lower(i.email) = me and i.used_at is null) then return join_business(); end if;
  if exists (select 1 from businesses x where lower(x.owner_email) = me) then
    raise exception 'This email already has a business with us. Sign in with it, or contact us.';
  end if;
  if exists (select 1 from platform_admins a where a.user_id = auth.uid()) then
    raise exception 'This login is for the LaaLa Console. Use another email for a business.';
  end if;
  if length(nm) < 2 or length(nm) > 80 then raise exception 'Enter your business name'; end if;
  if length(regexp_replace(ph, '\D', '', 'g')) < 7 or length(ph) > 30 then raise exception 'Enter a phone number we can reach you on'; end if;
  if tp not in ('restaurant', 'bar', 'lodge', 'hotel', 'shop', 'supermarket', 'pharmacy', 'boutique', 'salon', 'phoneshop', 'momo', 'hardware', 'bakery', 'water', 'hall', 'church') then
    raise exception 'Pick the type of business';
  end if;
  -- a brake against robots: at most 100 new businesses a day from self sign-up
  if (select count(*) from businesses where source = 'self' and created_at > now() - interval '1 day') >= 100 then
    raise exception 'Too many new sign-ups today. Please try again tomorrow, or contact us.';
  end if;
  select * into s from platform_settings where id = 1;
  insert into businesses (name, type, modules, plan, billing, licence_until, status, owner_email, contact_phone, founding, source)
  values (nm, tp, '{}'::jsonb, 'Trial', 'monthly', current_date + coalesce(s.trial_days, 30), 'active', me, ph,
          (select count(*) from businesses where founding) < coalesce(s.founding_limit, 0), 'self')
  returning id into b;
  insert into invites (business_id, email, role) values (b, me, 'owner');
  return join_business();
end $$;

-- The console marks the clients who signed up by themselves.
create or replace function admin_client_sources() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform admin_check();
  return coalesce((select jsonb_object_agg(b.id, b.source) from businesses b where b.source is not null), '{}'::jsonb);
end $$;

revoke all on function start_my_business(jsonb), admin_client_sources() from public, anon;
grant execute on function start_my_business(jsonb), admin_client_sources() to authenticated;

select 'Part 34 done' as result;

-- ===================== parts/35-no-copies.sql =====================
-- Part 35 (13 Dec 2026): a client cannot be added twice.
-- Tapping "Add client" again while the internet was slow made copies of the same business.
-- The console now waits for the first tap, and the database refuses a second business with the
-- same name and the same owner email.

create or replace function no_copy_business() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.owner_email is not null and exists (
       select 1 from businesses b where b.id <> new.id
         and lower(trim(b.name)) = lower(trim(new.name)) and lower(trim(b.owner_email)) = lower(trim(new.owner_email))) then
    raise exception 'This client is already in your list (same name and owner email)';
  end if;
  return new;
end $$;
revoke all on function no_copy_business() from public, anon, authenticated;

drop trigger if exists businesses_no_copy on businesses;
create trigger businesses_no_copy before insert on businesses for each row execute function no_copy_business();

select 'Part 35 done' as result;

-- ===================== parts/36-licence-code.sql =====================
-- Part 36 (13 Dec 2026): every client has a licence code, shown on its licence certificate
-- (console and the client's Licence page). Made once when the business is added; nobody can change it.
-- Format: LL-XXXX-XXXX-XXXX, letters and numbers that are easy to read (no 0/O, 1/I/L).

alter table businesses add column if not exists licence_code text;

create or replace function new_licence_code() returns text language plpgsql volatile set search_path = public as $$
declare a text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; c text; i int;
begin
  loop
    c := 'LL';
    for i in 0..11 loop
      if i % 4 = 0 then c := c || '-'; end if;
      c := c || substr(a, 1 + floor(random() * length(a))::int, 1);
    end loop;
    exit when not exists (select 1 from businesses where licence_code = c);
  end loop;
  return c;
end $$;

-- give the code on insert, and never let it change
create or replace function keep_licence_code() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.licence_code is null then new.licence_code := new_licence_code(); end if;
  else
    new.licence_code := coalesce(old.licence_code, new_licence_code());
  end if;
  return new;
end $$;
revoke all on function keep_licence_code(), new_licence_code() from public, anon, authenticated;

drop trigger if exists businesses_licence_code on businesses;
create trigger businesses_licence_code before insert or update on businesses for each row execute function keep_licence_code();

-- clients added before this part get their code now
update businesses set licence_code = new_licence_code() where licence_code is null;
create unique index if not exists businesses_licence_code on businesses (licence_code);

-- the console reads every client's code
create or replace function admin_licence_codes() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform admin_check();
  return coalesce((select jsonb_object_agg(b.id, b.licence_code) from businesses b), '{}'::jsonb);
end $$;
revoke all on function admin_licence_codes() from public, anon;
grant execute on function admin_licence_codes() to authenticated;

select 'Part 36 done' as result;
