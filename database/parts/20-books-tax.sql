-- BizDesk · books and taxes (Dec 2026). Safe to run again.
-- Costs paid from the bank, office safe or mobile money (not the till drawer) are expenses with paid_from.
alter table expenses add column if not exists paid_from text;
-- PAYE taken out of a payslip
alter table payroll add column if not exists paye numeric not null default 0;
-- Bills to pay: rent, light, water, internet, loans (once or every month)
select add_biz_table('bills');
alter table bills add column if not exists name text, add column if not exists payee text,
  add column if not exists amount numeric not null default 0, add column if not exists currency text not null default 'USD',
  add column if not exists due date, add column if not exists repeat text not null default 'none',
  add column if not exists status text not null default 'open', add column if not exists paid_at timestamptz,
  add column if not exists paid_from text, add column if not exists paid_by text, add column if not exists ref text;
-- Taxes marked paid, with the bank receipt number and a photo of the slip
select add_biz_table('tax_payments');
alter table tax_payments add column if not exists kind text, add column if not exists period text, add column if not exists name text,
  add column if not exists due date, add column if not exists amount numeric not null default 0,
  add column if not exists currency text not null default 'LRD', add column if not exists rate numeric,
  add column if not exists worked_out_usd numeric, add column if not exists paid_on date, add column if not exists receipt_no text,
  add column if not exists method text, add column if not exists slip text, add column if not exists paid_by text,
  add column if not exists void boolean not null default false;
