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
