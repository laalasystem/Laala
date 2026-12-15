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
