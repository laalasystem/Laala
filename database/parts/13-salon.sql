-- BizDesk · salon and barber shop (Dec 2026). Safe to run again.
-- Every business type planned so far (later parts add their own tools).
alter table businesses drop constraint if exists businesses_type_check;
alter table businesses add constraint businesses_type_check check (type in ('restaurant','bar','lodge','hotel','shop','supermarket','pharmacy','boutique',
  'salon','phoneshop','momo','hardware','bakery','water','hall','church'));

-- bookings for each stylist
select add_biz_table('appointments');
alter table appointments add column if not exists customer text, add column if not exists phone text,
  add column if not exists staff_id uuid, add column if not exists staff_name text,
  add column if not exists service_id uuid, add column if not exists service text,
  add column if not exists at timestamptz, add column if not exists mins int not null default 60,
  add column if not exists status text not null default 'booked', add column if not exists note text,
  add column if not exists order_id uuid;
create index if not exists appointments_at on appointments (business_id, at);

-- who did each service, and their commission
alter table order_items add column if not exists staff_id uuid, add column if not exists staff_name text;
alter table staff add column if not exists commission_pct numeric;
alter table payroll add column if not exists commission numeric not null default 0;
