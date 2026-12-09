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
