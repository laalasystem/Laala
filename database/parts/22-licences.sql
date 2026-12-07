-- BizDesk · licences (Dec 2026). Safe to run again.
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
