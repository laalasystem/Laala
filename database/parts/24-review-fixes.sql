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
