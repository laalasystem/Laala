-- Part 35 (13 Dec 2026): a client cannot be added twice.
-- Tapping "Add client" again while the internet was slow made copies of the same business.
-- The console now waits for the first tap, and the database refuses a second business with the
-- same name and the same owner email.

create or replace function no_copy_business() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.owner_email is not null and exists (
       select 1 from businesses b where b.id <> new.id
         and lower(trim(b.name)) = lower(trim(new.name)) and lower(trim(b.owner_email)) = lower(trim(new.owner_email))) then
    raise exception 'This client is already in your list (same name and owner email)';
  end if;
  return new;
end $$;
revoke all on function no_copy_business() from public, anon, authenticated;

drop trigger if exists businesses_no_copy on businesses;
create trigger businesses_no_copy before insert on businesses for each row execute function no_copy_business();

select 'Part 35 done' as result;
