-- Part 34: self sign-up (Abel, 13 Dec 2026).
-- Someone who signs in with an email that no business knows can start their own business:
-- it starts on the free trial (platform_settings.trial_days), shows in the console at once marked
-- "Signed up themselves", and the product owner can suspend it like any other client.
-- Their email must be confirmed before they can sign in at all (Supabase "Confirm email" is on).

alter table businesses add column if not exists source text;   -- 'self' = signed up in the app; null = added in the console or by a reseller

create or replace function start_my_business(p jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare me text; s platform_settings; b uuid; tp text := coalesce(nullif(p->>'type', ''), 'shop');
  nm text := trim(coalesce(p->>'name', '')); ph text := trim(coalesce(p->>'phone', ''));
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if exists (select 1 from members where user_id = auth.uid()) then return my_role(); end if;
  select lower(email) into me from auth.users where id = auth.uid();
  if me is null then raise exception 'Sign in first'; end if;
  -- someone the product owner or a reseller already added joins that business instead
  if exists (select 1 from invites i where lower(i.email) = me and i.used_at is null) then return join_business(); end if;
  if exists (select 1 from businesses x where lower(x.owner_email) = me) then
    raise exception 'This email already has a business with us. Sign in with it, or contact us.';
  end if;
  if exists (select 1 from platform_admins a where a.user_id = auth.uid()) then
    raise exception 'This login is for the LaaLa Console. Use another email for a business.';
  end if;
  if length(nm) < 2 or length(nm) > 80 then raise exception 'Enter your business name'; end if;
  if length(regexp_replace(ph, '\D', '', 'g')) < 7 or length(ph) > 30 then raise exception 'Enter a phone number we can reach you on'; end if;
  if tp not in ('restaurant', 'bar', 'lodge', 'hotel', 'shop', 'supermarket', 'pharmacy', 'boutique', 'salon', 'phoneshop', 'momo', 'hardware', 'bakery', 'water', 'hall', 'church') then
    raise exception 'Pick the type of business';
  end if;
  -- a brake against robots: at most 100 new businesses a day from self sign-up
  if (select count(*) from businesses where source = 'self' and created_at > now() - interval '1 day') >= 100 then
    raise exception 'Too many new sign-ups today. Please try again tomorrow, or contact us.';
  end if;
  select * into s from platform_settings where id = 1;
  insert into businesses (name, type, modules, plan, billing, licence_until, status, owner_email, contact_phone, founding, source)
  values (nm, tp, '{}'::jsonb, 'Trial', 'monthly', current_date + coalesce(s.trial_days, 30), 'active', me, ph,
          (select count(*) from businesses where founding) < coalesce(s.founding_limit, 0), 'self')
  returning id into b;
  insert into invites (business_id, email, role) values (b, me, 'owner');
  return join_business();
end $$;

-- The console marks the clients who signed up by themselves.
create or replace function admin_client_sources() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform admin_check();
  return coalesce((select jsonb_object_agg(b.id, b.source) from businesses b where b.source is not null), '{}'::jsonb);
end $$;

revoke all on function start_my_business(jsonb), admin_client_sources() from public, anon;
grant execute on function start_my_business(jsonb), admin_client_sources() to authenticated;

select 'Part 34 done' as result;
