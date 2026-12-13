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
