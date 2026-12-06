-- BizDesk · phone shop (Dec 2026). Safe to run again.
-- Phones sold by IMEI (serial number) with warranty, and repair tickets.
alter table menu_items add column if not exists serial boolean not null default false,
                       add column if not exists warranty_days int;
alter table order_items add column if not exists serial text;
select add_biz_table('serials');
alter table serials add column if not exists imei text, add column if not exists item_id uuid, add column if not exists stock_item_id uuid,
  add column if not exists status text not null default 'in_stock', add column if not exists cost numeric,
  add column if not exists order_id uuid, add column if not exists sold_at timestamptz, add column if not exists customer text,
  add column if not exists phone text, add column if not exists warranty_until date, add column if not exists note text;
create index if not exists serials_imei on serials (business_id, imei);
select add_biz_table('repairs');
alter table repairs add column if not exists number text, add column if not exists customer text, add column if not exists phone text,
  add column if not exists device text, add column if not exists imei text, add column if not exists problem text,
  add column if not exists left_items text, add column if not exists technician text, add column if not exists due date,
  add column if not exists price numeric not null default 0, add column if not exists currency text not null default 'USD',
  add column if not exists under_warranty boolean not null default false, add column if not exists status text not null default 'received',
  add column if not exists stages jsonb not null default '{}'::jsonb, add column if not exists note text;
alter table payments add column if not exists repair_id uuid;
