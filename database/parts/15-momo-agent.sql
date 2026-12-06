-- BizDesk · mobile money agent (Dec 2026). Safe to run again.
-- Every cash in / cash out / float purchase, and balance counts (kind = count, balances jsonb).
select add_biz_table('momo_tx');
alter table momo_tx add column if not exists kind text not null default 'cash_in', add column if not exists network text,
  add column if not exists currency text not null default 'LRD', add column if not exists amount numeric not null default 0,
  add column if not exists commission numeric not null default 0, add column if not exists phone text, add column if not exists customer text,
  add column if not exists id_no text, add column if not exists ref text, add column if not exists balances jsonb,
  add column if not exists by_name text, add column if not exists at timestamptz not null default now();
