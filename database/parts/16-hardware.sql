-- BizDesk · hardware and building materials (Dec 2026). Safe to run again.
-- Big packs get their own name (bundle, bag, box); deliveries to the site with a delivery note.
alter table menu_items add column if not exists pack_name text;
select add_biz_table('deliveries');
alter table deliveries add column if not exists order_id uuid, add column if not exists number text, add column if not exists customer text,
  add column if not exists phone text, add column if not exists address text, add column if not exists due date,
  add column if not exists driver text, add column if not exists vehicle text, add column if not exists fee numeric not null default 0,
  add column if not exists currency text not null default 'LRD', add column if not exists status text not null default 'waiting',
  add column if not exists stages jsonb not null default '{}'::jsonb, add column if not exists received_by text;
