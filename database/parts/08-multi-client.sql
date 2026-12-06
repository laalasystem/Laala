-- BizDesk · part 8: many client businesses in one system.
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
