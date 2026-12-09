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
