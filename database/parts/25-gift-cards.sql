-- BizDesk · gift cards (Dec 2026). Safe to run again.
-- A gift card is sold for money (payments.gift_card_id, no order) and spent at the till
-- (payments.method = 'Gift card'). What is left on a card = its value minus its uses.
-- The money a business holds on unspent cards is money it owes its customers.
--
-- No card can be spent twice, also with the internet off:
--  * "One till" (default): only one device may take gift cards. It keeps its own list of uses,
--    so it can work offline. With only one device in the business, that device is the till.
--  * "Any till": every till may take gift cards, but each use goes straight to the database
--    through gift_spend(), which locks the card first. Needs the internet.
-- The database refuses any use that would take a card below zero, whatever the device says.

select add_biz_table('gift_cards');
alter table gift_cards add column if not exists code text not null default '',
  add column if not exists value numeric not null default 0, add column if not exists currency text not null default 'USD',
  add column if not exists buyer text, add column if not exists buyer_phone text,
  add column if not exists to_name text, add column if not exists to_phone text, add column if not exists message text,
  add column if not exists expires date, add column if not exists status text not null default 'active',
  add column if not exists sold_by text, add column if not exists sold_at timestamptz not null default now(),
  add column if not exists replaces uuid, add column if not exists note text;
create unique index if not exists gift_cards_code on gift_cards (business_id, code);
do $$ begin
  alter table gift_cards add constraint gift_cards_ok check (value > 0 and currency in ('USD', 'LRD') and status in ('active', 'blocked', 'cancelled') and length(code) >= 12);
exception when duplicate_object then null; end $$;

select add_biz_table('gift_card_uses');
alter table gift_card_uses add column if not exists card_id uuid not null, add column if not exists order_id uuid,
  add column if not exists amount numeric not null default 0, add column if not exists currency text not null default 'USD',
  add column if not exists kind text not null default 'spend', add column if not exists till uuid,
  add column if not exists by_name text, add column if not exists at timestamptz not null default now(),
  add column if not exists void boolean not null default false, add column if not exists void_reason text;
create index if not exists gift_card_uses_card on gift_card_uses (card_id);

alter table payments add column if not exists gift_card_id uuid;

-- A card's code, value and money cannot change once sold. A cancelled card stays cancelled.
create or replace function gift_card_protect() returns trigger language plpgsql as $$
begin
  new.code := old.code; new.value := old.value; new.currency := old.currency; new.sold_at := old.sold_at;
  if old.status = 'cancelled' then new.status := 'cancelled'; end if;
  if new.status = 'cancelled' and old.status <> 'cancelled' and exists (select 1 from gift_card_uses u where u.card_id = old.id and not u.void and not u.deleted) then
    raise exception 'This gift card has been used, so it cannot be cancelled';
  end if;
  return new;
end $$;
drop trigger if exists gift_cards_protect on gift_cards;
create trigger gift_cards_protect before update on gift_cards for each row execute function gift_card_protect();

-- Spending: checked here, with the card locked, so two tills can never spend the same money.
create or replace function gift_use_check() returns trigger language plpgsql as $$
declare c gift_cards; s jsonb; left_now numeric; rpc boolean := coalesce(current_setting('bd.gift_rpc', true), '') = 'on';
  one_dev uuid; n_dev int;
begin
  -- the same record uploaded again (for example after a void): the update rules below apply
  if exists (select 1 from gift_card_uses x where x.id = new.id) then return new; end if;
  select * into c from gift_cards where id = new.card_id and business_id = new.business_id for update;
  if not found then raise exception 'Gift card not found'; end if;
  new.currency := c.currency;
  if new.void or new.deleted then return new; end if;
  if not (new.amount > 0) then raise exception 'Gift card amount must be more than zero'; end if;
  if c.status <> 'active' and not (new.kind = 'moved' and c.status = 'blocked') then raise exception 'This gift card is %', c.status; end if;
  if c.expires is not null and c.expires < current_date - 1 then raise exception 'This gift card expired on %', c.expires; end if;
  select coalesce(sum(amount), 0) into left_now from gift_card_uses where card_id = c.id and not void and not deleted;
  left_now := c.value - left_now;
  if new.amount > left_now + 0.005 then raise exception 'Not enough on this gift card: % left', round(left_now, 2); end if;
  select settings->'gift' into s from businesses where id = new.business_id;
  if coalesce(s->>'mode', 'one') = 'any' then
    if not rpc then raise exception 'Gift cards need the internet at the till (Any till)'; end if;
  else
    if nullif(s->>'till', '') is not null then
      if new.till is null or new.till::text <> s->>'till' then raise exception 'Gift cards are taken only at the gift card till'; end if;
    else
      select count(*), min(id::text)::uuid into n_dev, one_dev from devices where business_id = new.business_id and not deleted;
      if n_dev <> 1 or new.till is distinct from one_dev then raise exception 'Choose the gift card till in Settings → Gift cards'; end if;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists gift_card_uses_check on gift_card_uses;
create trigger gift_card_uses_check before insert on gift_card_uses for each row execute function gift_use_check();

-- A use can only be voided (the money goes back on the card), never changed or brought back.
create or replace function gift_use_protect() returns trigger language plpgsql as $$
begin
  new.card_id := old.card_id; new.amount := old.amount; new.currency := old.currency; new.order_id := old.order_id;
  new.kind := old.kind; new.till := old.till; new.at := old.at;
  if old.void then new.void := true; end if;
  if old.deleted then new.deleted := true; end if;
  return new;
end $$;
drop trigger if exists gift_card_uses_protect on gift_card_uses;
create trigger gift_card_uses_protect before update on gift_card_uses for each row execute function gift_use_protect();

-- "Any till": spend from a card online, with the card locked. Returns the saved use.
create or replace function gift_spend(p jsonb) returns jsonb language plpgsql set search_path = public as $$
declare r gift_card_uses;
begin
  perform set_config('bd.gift_rpc', 'on', true);
  insert into gift_card_uses (id, card_id, order_id, amount, kind, till, by_name, at, created_by, device)
  values (coalesce((p->>'id')::uuid, gen_random_uuid()), (p->>'card_id')::uuid, nullif(p->>'order_id', '')::uuid, (p->>'amount')::numeric,
          coalesce(nullif(p->>'kind', ''), 'spend'), nullif(p->>'till', '')::uuid, p->>'by_name', now(), p->>'by_name', p->>'device')
  returning * into r;
  perform set_config('bd.gift_rpc', '', true);
  return to_jsonb(r);
end $$;
revoke all on function gift_spend(jsonb) from public, anon;
grant execute on function gift_spend(jsonb) to authenticated;
