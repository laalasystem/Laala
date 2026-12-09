-- BizDesk · loyalty points list and the public gift card balance page (Dec 2026). Safe to run again.

-- ---------- loyalty points ----------
-- Every earn and use is its own line, so two tills working offline never overwrite each other's points.
-- A customer's points = customers.points (what they had before this list) + the lines that are not void.
select add_biz_table('points_moves');
alter table points_moves add column if not exists customer_id uuid not null, add column if not exists order_id uuid,
  add column if not exists points numeric not null default 0, add column if not exists kind text not null default 'earn',
  add column if not exists note text, add column if not exists by_name text,
  add column if not exists at timestamptz not null default now(), add column if not exists void boolean not null default false;
create index if not exists points_moves_customer on points_moves (customer_id);
do $$ begin
  alter table points_moves add constraint points_moves_ok check (kind in ('earn', 'use', 'add', 'take') and points = round(points)
    and ((kind in ('earn', 'add') and points > 0) or (kind in ('use', 'take') and points < 0)));
exception when duplicate_object then null; end $$;
-- A line cannot be changed afterwards, only made void (a voided sale gives its points back).
create or replace function points_protect() returns trigger language plpgsql as $$
begin
  new.customer_id := old.customer_id; new.order_id := old.order_id; new.points := old.points; new.kind := old.kind; new.at := old.at;
  if old.void then new.void := true; end if;
  return new;
end $$;
drop trigger if exists points_moves_protect on points_moves;
create trigger points_moves_protect before update on points_moves for each row execute function points_protect();

-- ---------- gift card balance page (balance.html) ----------
-- Anyone with a card can see what is left on it, with no login. Safe against guessing:
--  * codes are 12 letters and numbers from 32 signs (about 1 in a billion billion chance per guess);
--  * each phone or computer may get 10 wrong codes an hour, and a business 200 wrong codes an hour from everyone together;
--  * the page shows only the value, what is left, the end date and the last 4 signs: never names or phone numbers.
create table if not exists gift_checks (id bigserial primary key, business_id uuid not null, who text not null, ok boolean not null, at timestamptz not null default now());
create index if not exists gift_checks_who on gift_checks (who, at);
create index if not exists gift_checks_biz on gift_checks (business_id, at);
alter table gift_checks enable row level security;
revoke all on gift_checks from public, anon, authenticated;

-- Name, logo and colour for the top of the page.
create or replace function gift_page(b uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('name', name, 'logo', coalesce(settings->>'logo', ''), 'color', coalesce(settings->>'color', ''),
    'phone', coalesce(settings->>'phone', ''), 'whatsapp', coalesce(settings->>'whatsapp', ''))
  from businesses where id = b and status <> 'suspended'
$$;

create or replace function gift_balance(b uuid, p_code text) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare h jsonb; v_who text; v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')); g gift_cards; used numeric; st text; hit boolean;
begin
  begin h := nullif(current_setting('request.headers', true), '')::jsonb; exception when others then h := null; end;
  v_who := coalesce(nullif(h->>'cf-connecting-ip', ''), nullif(trim(split_part(coalesce(h->>'x-forwarded-for', ''), ',', 1)), ''), 'unknown');
  if not exists (select 1 from businesses where id = b) then return jsonb_build_object('error', 'This link is not complete. Ask the shop for the right link.'); end if;
  if (select count(*) from gift_checks where who = v_who and not ok and at > now() - interval '1 hour') >= 10 then
    return jsonb_build_object('error', 'Too many wrong codes. Please try again in an hour.'); end if;
  if (select count(*) from gift_checks where business_id = b and not ok and at > now() - interval '1 hour') >= 200 then
    return jsonb_build_object('error', 'The balance check is busy. Please try again later, or ask at the shop.'); end if;
  if (select count(*) from gift_checks where who = v_who and at > now() - interval '1 hour') >= 60 then
    return jsonb_build_object('error', 'Too many checks. Please try again in an hour.'); end if;
  delete from gift_checks where at < now() - interval '2 days';
  if length(v_code) < 12 then return jsonb_build_object('error', 'Type the whole code: 12 letters and numbers.'); end if;
  select * into g from gift_cards where business_id = b and gift_cards.code = v_code and not deleted;
  hit := found;
  insert into gift_checks (business_id, who, ok) values (b, v_who, hit);
  if not hit then return jsonb_build_object('error', 'No gift card with this code. Check each letter and number.'); end if;
  select coalesce(sum(amount), 0) into used from gift_card_uses where card_id = g.id and not void and not deleted;
  st := case when g.status = 'cancelled' then 'cancelled' when g.status = 'blocked' then 'stopped'
             when g.expires is not null and g.expires < current_date then 'expired' when g.value - used < 0.005 then 'used' else 'active' end;
  return jsonb_build_object('value', g.value, 'currency', g.currency, 'left', greatest(0, round(g.value - used, 2)), 'expires', g.expires,
    'status', st, 'last4', right(g.code, 4), 'sold', g.sold_at::date);
end $$;

revoke all on function gift_page(uuid), gift_balance(uuid, text) from public;
grant execute on function gift_page(uuid), gift_balance(uuid, text) to anon, authenticated;

select 'Points and balance page done' as result;
