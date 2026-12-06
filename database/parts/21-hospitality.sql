-- BizDesk · restaurant and lodge (Dec 2026). Safe to run again.
-- Housekeeping: clean, dirty (needs cleaning), out (out of order)
alter table rooms add column if not exists housekeeping text not null default 'clean',
  add column if not exists out_reason text, add column if not exists cleaned_by text, add column if not exists cleaned_at timestamptz;
-- Room types can be the business's own words ("Deluxe", "Family room")
alter table rooms alter column type set default 'Standard room';
-- Guest register on each stay
alter table stays add column if not exists id_type text, add column if not exists id_no text, add column if not exists nationality text,
  add column if not exists address text, add column if not exists coming_from text, add column if not exists going_to text,
  add column if not exists purpose text, add column if not exists guests int, add column if not exists reservation_id uuid;
-- A booking for one room, with a deposit paid before arrival
alter table reservations add column if not exists room_id uuid;
alter table payments add column if not exists reservation_id uuid;
-- Restaurant: a bill joined into another table's bill
alter table orders add column if not exists merged_into uuid;
alter table orders drop constraint if exists orders_status_check;
alter table orders add constraint orders_status_check check (status in ('open','paid','void','invoiced','pending','rejected','merged'));
