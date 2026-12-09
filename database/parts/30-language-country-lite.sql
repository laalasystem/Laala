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
