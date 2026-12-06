-- Tests that each client's data stays private, and that only the product owner manages clients.
-- Run with tests/db/run.sh (needs a local PostgreSQL). Any failure stops the run with "FAILED: …".
\set ON_ERROR_STOP 1
\set QUIET 1

create schema if not exists test;
create or replace function test.ok(cond boolean, msg text) returns text language plpgsql as $$
begin
  if cond is not true then raise exception 'FAILED: %', msg; end if;
  return 'PASS: ' || msg;
end $$;
-- Expect an error: run sql, and pass only if it fails.
create or replace function test.fails(sql text, msg text) returns text language plpgsql as $$
begin
  begin execute sql; exception when others then return 'PASS: ' || msg || ' (refused: ' || sqlerrm || ')'; end;
  raise exception 'FAILED: % (it was allowed)', msg;
end $$;
grant usage on schema test to anon, authenticated;
grant execute on all functions in schema test to anon, authenticated;

-- people
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'abel@product.test'),
  ('00000000-0000-0000-0000-000000000001', 'owner1@shop.test'),
  ('00000000-0000-0000-0000-000000000002', 'owner2@pharmacy.test'),
  ('00000000-0000-0000-0000-000000000003', 'owner3@lodge.test'),
  ('00000000-0000-0000-0000-000000000009', 'stranger@nowhere.test');

-- ===== product owner =====
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select test.ok(claim_product_owner(), 'the first person to claim becomes the product owner');
select test.ok(is_admin(), 'Abel is the product owner');
select test.ok(admin_create_client('{"name":"Mama Shop","type":"shop","owner_email":"Owner1@shop.test","plan":"Starter","billing":"monthly","licence_until":"2027-01-06"}') is not null, 'Abel adds a shop');
select test.ok(admin_create_client('{"name":"Sunrise Pharmacy","type":"pharmacy","owner_email":"owner2@pharmacy.test","billing":"annual"}') is not null, 'Abel adds a pharmacy');
select test.ok(admin_create_client('{"name":"Ocean Lodge","type":"lodge","owner_email":"owner3@lodge.test","modules":{"tables":true}}') is not null, 'Abel adds a lodge with tables switched on');
select test.fails($$select admin_create_client('{"name":"Bad","type":"spaceship","owner_email":"x@y.test"}')$$, 'an unknown business type is refused');
select test.fails($$select admin_create_client('{"name":"No email","type":"shop"}')$$, 'a client without an owner email is refused');
select test.ok(jsonb_array_length(admin_list_clients()) = 3, 'Abel sees 3 clients in the console');
select test.ok((select count(*) from businesses) = 0, 'Abel cannot read client records directly');

-- ===== someone else tries to be the product owner =====
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000009';
select test.ok(not claim_product_owner(), 'a second person cannot become the product owner');
select test.fails($$select admin_list_clients()$$, 'a stranger cannot open the console');
select test.fails($$select admin_create_client('{"name":"Hack","type":"shop","owner_email":"h@h.test"}')$$, 'a stranger cannot add clients');
select test.ok(join_business() is null, 'a stranger who signs up joins no business');
select test.fails($$select setup_business('My own')$$, 'a stranger cannot create a business by signing up');

-- ===== owners join their businesses =====
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
select test.ok(join_business() = 'owner', 'shop owner joins with the invited email (any capital letters)');
select test.ok((select type from businesses) = 'shop', 'shop owner sees their business type');
insert into staff (id, name, role) values ('10000000-0000-0000-0000-000000000001', 'Mama', 'owner');
insert into menu_items (id, name, price, barcode) values ('10000000-0000-0000-0000-000000000002', 'Rice 25kg', 30, '6001234567890');
insert into orders (id, number, rate) values ('10000000-0000-0000-0000-000000000003', 'A-1001', 190);
insert into payments (id, order_id, method, currency, amount, rate) values ('10000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000003', 'Orange Money', 'LRD', 5700, 190);
select test.ok((select count(*) from menu_items) = 1, 'shop owner sees their product');
select test.fails($$update businesses set licence_until = '2099-01-01'$$, 'a client cannot extend their own licence');
select test.fails($$update businesses set modules = '{"rooms":true}'$$, 'a client cannot switch on parts themselves');
select test.fails($$update businesses set type = 'hotel'$$, 'a client cannot change their business type');
update businesses set settings = '{"address":"Broad Street"}';
select test.ok((select settings->>'address' from businesses) = 'Broad Street', 'a client owner can change their own settings');
select test.ok(add_device_account('tills@shop.test') = 'invited', 'owner invites a staff devices login that does not exist yet');
select test.fails($$delete from orders$$, 'nobody can delete records');

set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000002';
select test.ok(join_business() = 'owner', 'pharmacy owner joins');
insert into menu_items (id, name, price) values ('20000000-0000-0000-0000-000000000002', 'Paracetamol', 1);
select test.ok((select count(*) from menu_items) = 1, 'pharmacy sees only its own product');
select test.ok((select count(*) from orders) = 0, 'pharmacy cannot see the shop''s sales');
select test.ok((select count(*) from payments) = 0, 'pharmacy cannot see the shop''s payments');
select test.ok((select count(*) from businesses) = 1, 'pharmacy sees only its own business');
select test.fails($$insert into menu_items (id, business_id, name, price) values (gen_random_uuid(), (select business_id from members where user_id = '00000000-0000-0000-0000-000000000001'), 'Sneaky', 1)$$, 'pharmacy cannot add a record into the shop');
update menu_items set price = 0 where id = '10000000-0000-0000-0000-000000000002';
select test.ok(true, 'pharmacy tried to change the shop''s price…');
select test.fails($$select add_device_account('owner1@shop.test')$$, 'a login of another business cannot be taken over');

set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000003';
select test.ok(join_business() = 'owner', 'lodge owner joins');
select test.ok((select (modules->>'tables')::boolean from businesses), 'lodge sees the extra part switched on for it');

-- ===== the staff devices login signs up later and joins the shop =====
reset role;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000011', 'tills@shop.test');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000011';
select test.ok(join_business() = 'device', 'staff devices login joins the shop as a device');
select test.ok((select price from menu_items where id = '10000000-0000-0000-0000-000000000002') = 30, '…and the shop''s price was NOT changed by the pharmacy');
select test.ok((select count(*) from orders) = 1, 'the shop''s device sees the shop''s sales');
update businesses set name = 'Renamed';
select test.ok((select name from businesses) = 'Mama Shop', 'a device login cannot change business details');

-- ===== Abel manages a client =====
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select admin_update_client((select (c->>'id')::uuid from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'Mama Shop'),
  '{"licence_until":"2027-12-31","billing":"annual","modules":{"expiry":true}}');
select test.ok((select c->>'licence_until' from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'Mama Shop') = '2027-12-31', 'Abel extends a licence');
select test.ok((select (c->>'owner_joined')::boolean from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'Mama Shop'), 'the console shows the owner has joined');
select test.ok((select (c->>'logins')::int from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'Mama Shop') = 2, 'the console shows 2 logins for the shop');
select test.ok((select count(*) from orders) = 0, 'Abel still cannot see any client''s sales');

-- ===== public pages (no login) only reach the business they name =====
reset role;
set role anon;
reset request.jwt.claim.sub;
select test.fails($$select * from menu_items$$, 'a visitor with no login cannot read products');
select test.fails($$select admin_list_clients()$$, 'a visitor with no login cannot open the console');
reset role;
select test.ok(not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
  'every table has row security switched on (so new Supabase default permissions cannot leak data)');
select 'ALL DATABASE TESTS PASSED' as result;
