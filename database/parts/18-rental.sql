-- BizDesk · hall, chair and tent rental (Dec 2026). Safe to run again.
select add_biz_table('rental_items');
alter table rental_items add column if not exists name text, add column if not exists kind text not null default 'item',
  add column if not exists qty_owned int not null default 1, add column if not exists price numeric not null default 0,
  add column if not exists currency text not null default 'LRD', add column if not exists per text not null default 'day',
  add column if not exists replace_cost numeric not null default 0, add column if not exists active boolean not null default true;
select add_biz_table('rentals');
alter table rentals add column if not exists number text, add column if not exists customer text, add column if not exists phone text,
  add column if not exists event text, add column if not exists address text, add column if not exists start date, add column if not exists finish date,
  add column if not exists lines jsonb not null default '[]'::jsonb, add column if not exists status text not null default 'booked',
  add column if not exists charges_usd numeric not null default 0, add column if not exists charges_note text,
  add column if not exists stages jsonb not null default '{}'::jsonb;
alter table payments add column if not exists rental_id uuid;
