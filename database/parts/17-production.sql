-- BizDesk · bakery and water factory (Dec 2026). Safe to run again.
-- Production: materials used (kind make) and goods made (kind made); recipes; distributors on credit.
alter table stock_moves drop constraint if exists stock_moves_kind_check;
alter table stock_moves add constraint stock_moves_kind_check check (kind in ('purchase','sale','waste','adjust','count','return','make','made'));
alter table menu_items add column if not exists production jsonb;   -- {yield, inputs: [{stock_item_id, qty}]}
alter table customers add column if not exists distributor boolean not null default false, add column if not exists route text;
select add_biz_table('production_runs');
alter table production_runs add column if not exists item_id uuid, add column if not exists name text,
  add column if not exists batches numeric not null default 1, add column if not exists qty_expected numeric not null default 0,
  add column if not exists qty_made numeric not null default 0, add column if not exists unit_cost numeric,
  add column if not exists materials jsonb not null default '[]'::jsonb, add column if not exists day date,
  add column if not exists by_name text, add column if not exists at timestamptz not null default now();
