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
