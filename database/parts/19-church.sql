-- BizDesk · church or ministry (Dec 2026). Safe to run again.
-- Giving is saved in payments (gift_type, giver, member_id, pledge_id) so it shows in Money and the cash count.
alter table payments add column if not exists gift_type text, add column if not exists giver text,
  add column if not exists member_id uuid, add column if not exists pledge_id uuid;
select add_biz_table('church_members');
alter table church_members add column if not exists name text, add column if not exists phone text, add column if not exists grp text,
  add column if not exists birthday date, add column if not exists address text, add column if not exists joined date,
  add column if not exists active boolean not null default true;
select add_biz_table('pledges');
alter table pledges add column if not exists member_id uuid, add column if not exists name text, add column if not exists purpose text,
  add column if not exists amount numeric not null default 0, add column if not exists currency text not null default 'USD', add column if not exists due date;
select add_biz_table('services');
alter table services add column if not exists name text, add column if not exists day date, add column if not exists men int not null default 0,
  add column if not exists women int not null default 0, add column if not exists children int not null default 0,
  add column if not exists visitors int not null default 0, add column if not exists total int not null default 0;
select add_biz_table('expense_requests');
alter table expense_requests add column if not exists description text, add column if not exists amount numeric not null default 0,
  add column if not exists currency text not null default 'LRD', add column if not exists requested_by text,
  add column if not exists status text not null default 'pending', add column if not exists decided_by text, add column if not exists decided_at timestamptz;
