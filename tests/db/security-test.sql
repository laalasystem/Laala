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
select test.ok(admin_create_client('{"name":"Sunrise Pharmacy","type":"pharmacy","owner_email":"owner2@pharmacy.test","billing":"annual","notes":"Met at the trade fair"}') is not null, 'Abel adds a pharmacy');
select test.ok(admin_create_client('{"name":"Ocean Lodge","type":"lodge","owner_email":"owner3@lodge.test","modules":{"tables":true}}') is not null, 'Abel adds a lodge with tables switched on');
select test.ok((select c->>'notes' from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'Ocean Lodge') is null, 'a client added without notes has none');
select test.ok((select c->>'notes' from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'Sunrise Pharmacy') = 'Met at the trade fair', 'notes typed when adding a client are kept for Abel');
reset role;
select test.ok((select notes from businesses where name = 'Sunrise Pharmacy') is null, 'those notes are not on the client''s own record');
set role authenticated;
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
select admin_update_client((select (c->>'id')::uuid from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'Mama Shop'), '{"notes":"Slow payer, call Mama before the 5th"}');
select test.ok((select c->>'notes' from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'Mama Shop') = 'Slow payer, call Mama before the 5th', 'Abel writes private notes about a client');
select test.ok((select c->>'notes' from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'Ocean Lodge') is null, 'the notes belong to that client only');
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
select test.ok((select count(*) from businesses) = 1 and (select notes from businesses) is null, 'the shop cannot read the notes Abel wrote about it');
select test.fails($$select * from client_notes$$, 'the shop cannot open the notes table');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select admin_update_client((select (c->>'id')::uuid from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'Mama Shop'), '{"notes":""}');
select test.ok((select c->>'notes' from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'Mama Shop') is null, 'Abel can clear the notes');
select test.ok((select count(*) from orders) = 0, 'Abel still cannot see any client''s sales');

-- ===== licences =====
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select admin_save_platform('{"orange_number":"0770 000 111","mtn_number":"0880 000 222"}');
select test.ok((admin_platform()->>'orange_number') = '0770 000 111', 'Abel sets the Orange Money number for renewals');
select test.ok((select c->>'plan' = 'Trial' and (c->>'licence_until')::date = current_date + 30 and c->>'state' = 'trial'
  from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'Ocean Lodge'), 'a new client without a date gets a 30-day free trial');
select test.ok((select bool_and((c->>'founding')::boolean) from jsonb_array_elements(admin_list_clients()) c), 'the first clients are founding clients');
-- the shop's licence ended 10 days ago: read-only
select admin_update_client((select (c->>'id')::uuid from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'Mama Shop'),
  jsonb_build_object('licence_until', current_date - 10, 'plan', 'Starter', 'billing', 'monthly'));
select test.ok((select c->>'state' from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'Mama Shop') = 'readonly', 'ten days after the end the shop is read-only');
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000011';
select test.ok((select count(*) from orders) = 1, 'a read-only shop can still see its records');
select test.fails($$insert into orders (number, rate) values ('A-1002', 190)$$, 'a read-only shop cannot make new sales');
select test.fails($$update menu_items set price = 1$$, 'a read-only shop cannot change prices');
insert into activity_log (id, action) values (gen_random_uuid(), 'Signed in');
select test.ok(true, 'a read-only shop can still sign in (activity log)');
-- in the grace days it still works
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select admin_update_client((select (c->>'id')::uuid from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'Mama Shop'), jsonb_build_object('licence_until', current_date - 3));
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000011';
select test.ok(licence_info()->>'state' = 'grace', 'three days after the end the shop is in its grace days');
insert into orders (id, number, rate) values (gen_random_uuid(), 'A-1002', 190);
select test.ok((select count(*) from orders) = 2, 'in the grace days the shop can still sell');
-- renewal
select test.ok((licence_info()->'prices'->'Starter'->>'annual')::numeric = 70, 'founding client: Starter for a year = 10 months x $10 less 30% = $70');
select test.fails($$insert into licence_payments (business_id, amount_usd) values (my_business(), 0)$$, 'a client cannot write a payment directly');
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
select test.fails($$update businesses set founding = false$$, 'the owner cannot change the founding offer');
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000011';
select test.fails($$select request_renewal('Starter', 'annual', 'Orange Money', '12', '')$$, 'a renewal needs a real transaction ID');
select test.ok((request_renewal('Starter', 'annual', 'Orange Money', 'OM241207.1530.A1', '0777123456')->>'amount_usd')::numeric = 70, 'the shop sends a yearly renewal paid by Orange Money');
select test.fails($$select request_renewal('Starter', 'monthly', 'MTN MoMo', 'om241207.1530.a1', '')$$, 'the same transaction ID cannot be used twice');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select test.ok(admin_confirm_payment((select (p->>'id')::uuid from jsonb_array_elements(admin_list_payments()) p where p->>'ref' = 'OM241207.1530.A1'))
  = (current_date + interval '12 months')::date, 'Abel confirms: the licence runs 12 months from today');
select test.ok((select c->>'state' = 'paid' and c->>'billing' = 'annual' from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'Mama Shop'), 'the shop is paid again, yearly');
select test.fails($$select admin_confirm_payment((select (p->>'id')::uuid from jsonb_array_elements(admin_list_payments()) p where p->>'ref' = 'OM241207.1530.A1'))$$, 'a payment cannot be confirmed twice');
-- referral: a new client brought by the shop
reset role;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000004', 'owner4@kid.test');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select admin_create_client(jsonb_build_object('name', 'Kid Shop', 'type', 'shop', 'owner_email', 'owner4@kid.test',
  'referred_by', lower((select c->>'ref_code' from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'Mama Shop'))));
select test.fails($$select admin_create_client('{"name":"X","type":"shop","owner_email":"x@x.test","referred_by":"NOPE00"}')$$, 'an unknown referral code is refused');
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000004';
select join_business();
select request_renewal('Business', 'monthly', 'MTN MoMo', 'MP241207.0001', null);
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select admin_confirm_payment((select (p->>'id')::uuid from jsonb_array_elements(admin_list_payments()) p where p->>'ref' = 'MP241207.0001'));
select test.ok((select (c->>'licence_until')::date from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'Mama Shop') = (current_date + interval '13 months')::date,
  'the shop gets 1 free month when the client it brought pays');
-- an owner with 3 businesses gets 20% off each (when not a founding client)
select admin_save_platform('{"founding_limit":0}');
select admin_create_client('{"name":"Chain 1","type":"shop","owner_email":"chain@owner.test"}');
select admin_create_client('{"name":"Chain 2","type":"shop","owner_email":"chain@owner.test"}');
select test.ok((select (c->'discount'->>'pct')::numeric from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'Chain 1') = 0, 'two businesses: no discount yet');
select admin_create_client('{"name":"Chain 3","type":"shop","owner_email":"chain@owner.test"}');
select test.ok((select bool_and((c->'discount'->>'pct')::numeric = 20 and not (c->>'founding')::boolean) from jsonb_array_elements(admin_list_clients()) c where c->>'name' like 'Chain %'), 'three businesses: 20% off each');
select admin_save_platform('{"founding_limit":50}');
-- ===== one owner, many businesses =====
select test.ok(admin_create_client('{"name":"Mama Shop Two","type":"shop","owner_email":"owner1@shop.test"}') is not null, 'Abel adds a second business for an owner who already has one');
select test.ok((select (c->>'owner_joined')::boolean and (c->>'owner_has')::int = 2 from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'Mama Shop Two'), 'the console shows that owner is already in and has 2 businesses');
reset role;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000c', 'chain@owner.test');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select test.ok(join_business() = 'owner', 'the owner of three businesses signs in once');
select test.ok(jsonb_array_length(my_businesses()) = 3, 'All my businesses shows all three of them');
select test.ok((select count(*) from businesses) = 1, 'records still come from one business at a time (row security unchanged)');
select test.ok((select count(*) from jsonb_array_elements(my_businesses()) x where (x->>'here')::boolean) = 1, 'one of them is marked as the one this login works in');
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
select test.ok((select string_agg(x->>'name', ',' order by x->>'name') from jsonb_array_elements(my_businesses()) x) = 'Mama Shop,Mama Shop Two', 'the shop owner sees both her shops, and only hers');
select test.ok((select (x->>'sales_today')::numeric >= 0 and x ? 'week' and jsonb_array_length(x->'week') = 7 from jsonb_array_elements(my_businesses()) x where x->>'name' = 'Mama Shop'), 'each business has today, the last 7 days and more');
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000002';
select test.ok(jsonb_array_length(my_businesses()) = 1, 'the pharmacy owner sees only her own business');
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000009';
select test.ok(my_businesses() = '[]'::jsonb, 'a stranger sees no businesses');
select test.fails($$select biz_glance((select id from businesses limit 1))$$, 'nobody can ask for any business directly');
select test.fails($$select * from owner_links$$, 'nobody can read the owner links table');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select admin_update_client((select (c->>'id')::uuid from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'Mama Shop Two'), '{"owner_email":"someone.else@shop.test"}');
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
select test.ok(jsonb_array_length(my_businesses()) = 1, 'when Abel changes that business owner email, the first owner no longer sees it');

-- ===== terms of use, delete requests =====
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000004';
select test.fails($$update businesses set terms_version = '2026-12'$$, 'an owner cannot fake accepting the terms');
select test.ok(accept_terms('2026-12') is not null, 'the owner accepts the Terms of use');
select test.ok((select terms_version = '2026-12' and terms_by = 'owner4@kid.test' from businesses), 'the business records who accepted which terms and when');
insert into staff (id, name, role) values (gen_random_uuid(), 'Kid', 'owner');
insert into orders (id, number, rate) values ('40000000-0000-0000-0000-000000000003', 'K-1', 190);
insert into order_items (id, order_id, name, qty, price, currency) values (gen_random_uuid(), '40000000-0000-0000-0000-000000000003', 'Toy', 1, 5, 'USD');
insert into payments (id, order_id, method, currency, amount, rate) values (gen_random_uuid(), '40000000-0000-0000-0000-000000000003', 'Cash', 'USD', 5, 190);
select test.ok(request_deletion('Closing the shop') is not null, 'the owner asks for the business and its records to be deleted');
select test.fails($$select request_deletion('again')$$, 'only one open delete request at a time');
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000009';
select test.fails($$select accept_terms('2026-12')$$, 'a stranger cannot accept terms for a business');
select test.fails($$select admin_delete_business((select id from businesses limit 1), 'x')$$, 'a stranger cannot delete a client');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select test.ok((select count(*) from jsonb_array_elements(admin_list_requests()) r where r->>'business' = 'Kid Shop') = 1, 'Abel sees the delete request in the console');
select test.fails($$select admin_delete_business((select (r->>'business_id')::uuid from jsonb_array_elements(admin_list_requests()) r where r->>'business' = 'Kid Shop'), 'kid shop')$$, 'deleting needs the exact business name');
select test.ok(admin_delete_business((select (r->>'business_id')::uuid from jsonb_array_elements(admin_list_requests()) r where r->>'business' = 'Kid Shop'), 'Kid Shop') >= 4, 'Abel deletes the business and all its records');
reset role;
select test.ok(not exists (select 1 from businesses where name = 'Kid Shop') and not exists (select 1 from orders where number = 'K-1')
  and not exists (select 1 from members where user_id = '00000000-0000-0000-0000-000000000004'), 'nothing of the deleted business is left');
select test.ok((select count(*) from orders where number = 'A-1001') = 1, 'other clients'' records are untouched');
set role authenticated;


-- ===== gift cards: never spent twice, never below zero =====
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select admin_set_addons((select (c->>'id')::uuid from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'Mama Shop'), '{"device":1}');   -- Starter has 1 device: one extra for these two tills
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
insert into devices (id, name, code) values ('60000000-0000-0000-0000-00000000000a', 'Front till', 'G'), ('60000000-0000-0000-0000-00000000000b', 'Owner phone', 'H');
insert into gift_cards (id, code, value, currency, to_name) values ('60000000-0000-0000-0000-000000000001', 'ABCDEFGHJKLM', 20, 'USD', 'Musu');
select test.fails($$insert into gift_card_uses (card_id, amount, till) values ('60000000-0000-0000-0000-000000000001', 5, '60000000-0000-0000-0000-00000000000a')$$, 'with several devices, no gift card is spent until the owner chooses the gift card till');
update businesses set settings = settings || '{"gift":{"mode":"one","till":"60000000-0000-0000-0000-00000000000a"}}';
insert into gift_card_uses (id, card_id, amount, till) values ('60000000-0000-0000-0000-000000000011', '60000000-0000-0000-0000-000000000001', 5, '60000000-0000-0000-0000-00000000000a');
select test.ok((select currency from gift_card_uses where id = '60000000-0000-0000-0000-000000000011') = 'USD', 'the gift card till spends US$5 from a US$20 card');
select test.fails($$insert into gift_card_uses (card_id, amount, till) values ('60000000-0000-0000-0000-000000000001', 5, '60000000-0000-0000-0000-00000000000b')$$, 'another device cannot spend a card in One till mode');
select test.fails($$select gift_spend('{"card_id":"60000000-0000-0000-0000-000000000001","amount":5,"till":"60000000-0000-0000-0000-00000000000b"}')$$, 'another device cannot spend it online either in One till mode');
select test.fails($$insert into gift_card_uses (card_id, amount, till) values ('60000000-0000-0000-0000-000000000001', 15.01, '60000000-0000-0000-0000-00000000000a')$$, 'a card cannot go below zero (US$15 left, US$15.01 asked)');
update gift_card_uses set amount = 1, void = false where id = '60000000-0000-0000-0000-000000000011';
select test.ok((select amount from gift_card_uses where id = '60000000-0000-0000-0000-000000000011') = 5, 'a use cannot be made smaller afterwards');
update gift_cards set value = 500, code = 'ZZZZZZZZZZZZ' where id = '60000000-0000-0000-0000-000000000001';
select test.ok((select value = 20 and code = 'ABCDEFGHJKLM' from gift_cards where id = '60000000-0000-0000-0000-000000000001'), 'a card''s value and code cannot be changed after it is sold');
select test.fails($$update gift_cards set status = 'cancelled' where id = '60000000-0000-0000-0000-000000000001'$$, 'a card that was used cannot be cancelled');
update businesses set settings = settings || '{"gift":{"mode":"any"}}';
select test.fails($$insert into gift_card_uses (card_id, amount, till) values ('60000000-0000-0000-0000-000000000001', 1, '60000000-0000-0000-0000-00000000000a')$$, 'Any till mode: a use saved offline is refused (it must go through the internet)');
select test.ok((gift_spend('{"card_id":"60000000-0000-0000-0000-000000000001","amount":15,"till":"60000000-0000-0000-0000-00000000000b"}')->>'amount')::numeric = 15, 'Any till mode: any till spends the last US$15 online');
select test.fails($$select gift_spend('{"card_id":"60000000-0000-0000-0000-000000000001","amount":0.01}')$$, 'the same money cannot be spent again: the card is empty');
update gift_card_uses set void = true, void_reason = 'Sale voided' where id = '60000000-0000-0000-0000-000000000011';
select test.ok((gift_spend('{"card_id":"60000000-0000-0000-0000-000000000001","amount":5}')->>'amount')::numeric = 5, 'a voided sale puts the money back on the card');
update gift_card_uses set void = false where id = '60000000-0000-0000-0000-000000000011';
select test.ok((select void from gift_card_uses where id = '60000000-0000-0000-0000-000000000011'), 'a voided use cannot be brought back');
update gift_cards set status = 'blocked' where id = '60000000-0000-0000-0000-000000000001';
insert into gift_cards (id, code, value, currency) values ('60000000-0000-0000-0000-000000000002', 'MNPQRSTUVWXY', 1000, 'LRD');
select test.fails($$select gift_spend('{"card_id":"60000000-0000-0000-0000-000000000002","amount":1001}')$$, 'a L$1,000 card cannot pay L$1,001');
update gift_cards set status = 'blocked' where id = '60000000-0000-0000-0000-000000000002';
select test.fails($$select gift_spend('{"card_id":"60000000-0000-0000-0000-000000000002","amount":10}')$$, 'a stopped (lost) card cannot be spent');
select test.fails($$insert into gift_cards (code, value, currency) values ('ABCDEFGHJKLM', 5, 'USD')$$, 'two cards cannot have the same code');
update businesses set settings = settings - 'gift';
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000002';
select test.ok((select count(*) from gift_cards) = 0, 'another business cannot see the shop''s gift cards');
select test.fails($$select gift_spend('{"card_id":"60000000-0000-0000-0000-000000000002","amount":1}')$$, 'another business cannot spend the shop''s gift card');
reset role;

-- ===== loyalty points: one line per earn or use, never changed afterwards =====
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
insert into customers (id, name, phone, points) values ('61000000-0000-0000-0000-000000000001', 'Musu', '0777000111', 40);
insert into points_moves (id, customer_id, points, kind) values ('61000000-0000-0000-0000-000000000011', '61000000-0000-0000-0000-000000000001', 25, 'earn');
select test.fails($$insert into points_moves (customer_id, points, kind) values ('61000000-0000-0000-0000-000000000001', -5, 'earn')$$, 'an "earned" points line cannot take points away');
select test.fails($$insert into points_moves (customer_id, points, kind) values ('61000000-0000-0000-0000-000000000001', 2.5, 'add')$$, 'points are whole numbers');
update points_moves set points = 999 where id = '61000000-0000-0000-0000-000000000011';
select test.ok((select points from points_moves where id = '61000000-0000-0000-0000-000000000011') = 25, 'a points line cannot be changed afterwards (25 stays 25)');
update points_moves set void = true where id = '61000000-0000-0000-0000-000000000011';
update points_moves set void = false where id = '61000000-0000-0000-0000-000000000011';
select test.ok((select void from points_moves where id = '61000000-0000-0000-0000-000000000011'), 'points taken back by a voided sale cannot be brought back');
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000002';
select test.ok((select count(*) from points_moves) = 0, 'another business cannot see the shop''s points');
reset role;

-- ===== gift card balance page: no login, safe against guessing =====
select id as shop from businesses where name = 'Mama Shop' \gset
set role anon;
reset request.jwt.claim.sub;
set request.headers = '{"x-forwarded-for":"41.57.1.1, 10.0.0.1"}';
select test.ok(gift_page(:'shop')->>'name' = 'Mama Shop', 'the balance page shows the business name');
select test.ok((gift_balance(:'shop', 'mnpq rstu vwxy')->>'left')::numeric = 1000 and gift_balance(:'shop', 'MNPQ-RSTU-VWXY')->>'currency' = 'LRD', 'a customer sees L$1,000 left (code typed in small letters with spaces)');
select test.ok(gift_balance(:'shop', 'MNPQRSTUVWXY')->>'status' = 'stopped', 'a stopped card says so');
select test.ok(not (gift_balance(:'shop', 'MNPQRSTUVWXY') ?| array['to_name', 'buyer', 'buyer_phone', 'to_phone', 'code', 'message']), 'the page never gives names, phone numbers or the full code');
select test.ok(gift_balance(:'shop', 'ABCDEFGHJKLM')->>'left' = '0' or (gift_balance(:'shop', 'ABCDEFGHJKLM')->>'left')::numeric = 0, 'the spent US$20 card shows nothing left');
select test.ok(gift_balance(:'shop', 'ABCD')->>'error' like 'Type the whole code%', 'a short code is refused without counting as a guess');
select test.ok(gift_balance(:'shop', 'ZZZZZZZZZZZ' || n::text)->>'error' like 'No gift card%', 'wrong code ' || n || ' is refused') from generate_series(1, 9) n;
select test.ok(gift_balance(:'shop', 'ZZZZZZZZZZZZ')->>'error' like 'No gift card%', 'the 10th wrong code is refused');
select test.ok(gift_balance(:'shop', 'MNPQRSTUVWXY')->>'error' like 'Too many wrong codes%', 'after 10 wrong codes in an hour, that phone is stopped, even with a right code');
set request.headers = '{"x-forwarded-for":"41.57.2.2"}';
select test.ok((gift_balance(:'shop', 'MNPQRSTUVWXY')->>'left')::numeric = 1000, 'another customer''s phone still works');
reset role;
insert into gift_checks (business_id, who, ok) select :'shop', 'bot-' || n, false from generate_series(1, 200) n;
set role anon;
set request.headers = '{"x-forwarded-for":"41.57.3.3"}';
select test.ok(gift_balance(:'shop', 'MNPQRSTUVWXY')->>'error' like '%busy%', 'after 200 wrong codes in an hour from many phones, the page stops answering for that business');
select test.fails($$select * from gift_checks$$, 'nobody can read the list of balance checks');
select test.ok(gift_balance('00000000-0000-0000-0000-0000000000ee', 'MNPQRSTUVWXY')->>'error' like 'This link%', 'a made-up business gets nothing');
reset request.headers;
reset role;

-- ===== plans and add-ons =====
reset role;
reset request.headers;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select test.ok((admin_platform()->'plans'->'Starter'->>'devices')::int = 1 and (admin_platform()->'plans'->'Pro'->'features') ? 'online'
  and not ((admin_platform()->'plans'->'Starter'->'features') ? 'giftcards'), 'plans start as: Starter 1 device without gift cards, Pro with online orders');
select admin_update_client((select (c->>'id')::uuid from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'Mama Shop'), jsonb_build_object('plan', 'Starter'));
select admin_set_addons((select (c->>'id')::uuid from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'Mama Shop'), '{}');
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000011';
select test.ok((licence_info()->>'devices')::int = 1 and licence_info()->'my_addons' = '{}'::jsonb, 'the Starter shop may use 1 device and has no add-ons');
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
select test.fails($$update businesses set addons = '{"online":1}'$$, 'the owner cannot give itself an add-on');
select test.fails($$update businesses set gift_addons = '{"online":1}'$$, 'the owner cannot mark an add-on as a free gift');
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000011';
reset role;
delete from devices where business_id = (select id from businesses where name = 'Mama Shop');
set role authenticated;
insert into devices (id, name, code) values ('00000000-0000-0000-0000-0000000000d1', 'Front counter', 'A');
select test.ok(true, 'the first device of a Starter shop is set up');
select test.fails($$insert into devices (id, name, code) values (gen_random_uuid(), 'Back office', 'B')$$, 'a second device is refused on Starter (1 device)');
insert into devices (id, name, code) values ('00000000-0000-0000-0000-0000000000d1', 'Front counter', 'A') on conflict (id) do update set last_seen = now();
select test.ok(true, 'the first device can still upload itself again');
select test.fails($$select request_addon('{"madeup":1}', 'Orange Money', 'OM-ADDON-0000', '')$$, 'an add-on that does not exist is refused');
select test.ok((request_addon('{"device":1}', 'Orange Money', 'OM-ADDON-0001', '0777123456')->>'amount_usd')::numeric > 0, 'the shop pays for an extra device for the days left');
select test.ok((select kind = 'addon' and months = 0 from licence_payments where ref = 'OM-ADDON-0001'), 'it is an add-on payment: it does not extend the licence');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select test.ok(admin_confirm_payment((select (p->>'id')::uuid from jsonb_array_elements(admin_list_payments()) p where p->>'ref' = 'OM-ADDON-0001'))
  = (select (c->>'licence_until')::date from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'Mama Shop'), 'Abel confirms the add-on: the end date stays the same');
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000011';
select test.ok((licence_info()->>'devices')::int = 2 and licence_info()->'my_addons' = '{"device":1}'::jsonb, 'now the shop may use 2 devices');
insert into devices (id, name, code) values (gen_random_uuid(), 'Back office', 'B');
select test.ok(true, 'the second device is set up');
-- a renewal with add-ons: (Business $25 + Books $5 + 2 extra devices $6) less 30% founding = $25.20
select test.ok((request_renewal('Business', 'monthly', 'MTN MoMo', 'MP-ADD-0002', null, '{"books":1,"device":2,"madeup":1}')->>'amount_usd')::numeric = 25.2,
  'renewal on Business with Books and 2 extra devices costs $25.20 (30% founding discount); made-up add-ons are dropped');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select admin_confirm_payment((select (p->>'id')::uuid from jsonb_array_elements(admin_list_payments()) p where p->>'ref' = 'MP-ADD-0002'));
select test.ok((select c->>'plan' = 'Business' and c->'addons' = '{"books":1,"device":2}'::jsonb and (c->>'devices')::int = 5 and (c->>'devices_used')::int = 2
  and (c->>'price_monthly')::numeric = 25.2 from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'Mama Shop'), 'after the renewal: Business, Books, 5 devices allowed, 2 used, $25.20 a month');
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000011';
select test.ok((request_renewal('Business', 'monthly', 'Orange Money', 'OM-OLD-APP-01', '')->'addons') = '{"books":1,"device":2}'::jsonb, 'an older app that sends no add-ons keeps the ones the shop has');
select test.fails($$select admin_save_plans('{}', '[]')$$, 'a client cannot change the plans');
select test.fails($$select admin_set_addons(my_business(), '{"online":1}')$$, 'a client cannot use the console to give itself add-ons');
select test.fails($$select admin_set_addons(my_business(), '{}', '{"online":1}')$$, 'a client cannot give itself a free add-on');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select admin_reject_payment((select (p->>'id')::uuid from jsonb_array_elements(admin_list_payments()) p where p->>'ref' = 'OM-OLD-APP-01'), 'test');
-- gifts: Abel gives one of the 2 extra devices free; it is never charged, also after a renewal
select admin_set_addons((select (c->>'id')::uuid from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'Mama Shop'), '{"books":1,"device":2}', '{"device":1}');
select test.ok((select (c->>'price_monthly')::numeric = 23.1 and (c->>'devices')::int = 5 and c->'gift_addons' = '{"device":1}'::jsonb from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'Mama Shop'),
  'with 1 of the 2 extra devices free, the shop pays (25 + 5 + 3) less 30% = $23.10 and may still use 5 devices');
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000011';
select test.ok((request_renewal('Business', 'monthly', 'MTN MoMo', 'MP-GIFT-0003', null, '{"books":1}')->>'amount_usd')::numeric = 21, 'renewing with Books only costs (25 + 5) less 30% = $21: the gift is not charged');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select admin_confirm_payment((select (p->>'id')::uuid from jsonb_array_elements(admin_list_payments()) p where p->>'ref' = 'MP-GIFT-0003'));
select test.ok((select c->'addons' = '{"books":1,"device":1}'::jsonb and (c->>'devices')::int = 4 from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'Mama Shop'), 'after the renewal the free device is still there (4 devices allowed)');
select test.ok(admin_set_addons((select (c->>'id')::uuid from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'Chain 2'), '{"online":true,"device":"3"}') = '{"online":1,"device":3}'::jsonb, 'Abel gives a client add-ons by hand');
select test.fails($$select admin_save_plans('{"Starter":{"devices":0,"features":[]}}', '[]')$$, 'a plan needs at least 1 device');
select admin_save_plans(jsonb_set(admin_platform()->'plans', '{Starter,devices}', '2'), admin_platform()->'addons');
select test.ok((admin_platform()->'plans'->'Starter'->>'devices')::int = 2, 'Abel changes Starter to 2 devices');
select test.ok((select (c->>'devices')::int from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'Chain 1') = 10, 'a client on its free trial may use as many devices as Pro (10)');
reset role;

-- ===== the small "what changed" question (part 30) =====
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000011';
select test.ok((sync_changes('["menu_items","orders","pg_authid","members"]')->>'orders')::timestamptz is not distinct from (select max(updated_at) from orders),
  'a client asks which tables changed and gets only its own newest change');
select test.ok(not (sync_changes('["pg_authid","members","businesses"]') ?| array['pg_authid','members','businesses']), 'the question only answers for business tables, nothing else');
reset role;

-- ===== launch tools (part 31): checks, NASSCORP, resellers =====
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
select test.ok((select count(*) from momo_checks) = 0 and (select count(*) from stock_checks) = 0, 'mobile money and stock checks are business tables a client can read (its own only)');
insert into momo_checks (day, seen, missing) values (current_date, 3, 1);
insert into stock_checks (day, missing_usd) values (current_date, 12);
select test.ok((select count(*) from momo_checks) = 1 and (select business_id from stock_checks limit 1) = my_business(), 'a client saves checks into its own business');
select test.fails($$select * from resellers$$, 'a client cannot read the reseller list');
select test.fails($$select * from reseller_earnings$$, 'a client cannot read what resellers earn');
select test.fails($$select reseller_home()$$, 'a client is not a reseller');
select test.fails($$select admin_save_reseller('{"name":"Me","email":"me@x.test","code":"MEE","pct":50}')$$, 'a client cannot add a reseller');
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000002';
select test.ok((select count(*) from momo_checks) = 0, 'another client does not see those checks');
reset role;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000e1', 'agent@resell.test'), ('00000000-0000-0000-0000-0000000000e2', 'other@resell.test');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select test.ok(admin_save_reseller('{"name":"Moses","email":"Agent@resell.test","code":"ag-moses","pct":20,"months":12}') is not null, 'Abel adds a reseller (20% for the first 12 months of each client)');
select test.fails($$select admin_save_reseller('{"name":"Copy","email":"x@resell.test","code":"AG-MOSES","pct":10}')$$, 'two resellers cannot have the same code');
select test.fails($$select admin_save_reseller('{"name":"Owner","email":"owner1@shop.test","code":"OWN1","pct":10}')$$, 'a client login cannot be a reseller');
select test.fails($$select admin_save_reseller('{"name":"Greedy","email":"g@resell.test","code":"GRD","pct":120}')$$, 'the cut cannot be over 100%');
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e2';
select test.ok(not reseller_claim(), 'someone not on the list does not become a reseller');
select test.fails($$select reseller_add_client('{"name":"X","owner_email":"x@y.test","contact_phone":"0777"}')$$, 'and cannot add clients');
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select test.ok(reseller_claim(), 'the reseller signs in with the email Abel entered and is linked');
select test.ok(reseller_add_client('{"name":"Blessed Bar","type":"bar","owner_email":"owner@blessed.test","contact_phone":"0886 777 888"}') is not null, 'the reseller signs up a client');
select test.fails($$select reseller_add_client('{"name":"Steal","type":"shop","owner_email":"owner1@shop.test","contact_phone":"0777"}')$$, 'a reseller cannot sign up an owner who is already a client');
select test.ok((reseller_home()->'clients'->0->>'state') = 'trial' and not (reseller_home()->'clients'->0 ? 'settings'), 'the reseller sees the client''s licence, not its records or settings');
select test.ok((select count(*) from businesses) = 0 and (select count(*) from orders) = 0, 'the reseller cannot read any business or its sales directly');
reset role;
select test.ok((select plan from businesses where name = 'Blessed Bar') = 'Trial' and (select count(*) from invites where email = 'owner@blessed.test') = 1, 'the client is on the free trial with an invitation for the owner');
-- the client pays $25 and Abel confirms: the reseller earns 20% = $5, once
insert into licence_payments (business_id, kind, plan, billing, months, amount_usd, method, ref) select id, 'renewal', 'Business', 'monthly', 1, 25, 'Orange Money', 'PP-RES-1' from businesses where name = 'Blessed Bar';
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select admin_confirm_payment((select (p->>'id')::uuid from jsonb_array_elements(admin_list_payments()) p where p->>'ref' = 'PP-RES-1'));
select test.ok((select (r->>'owed')::numeric from jsonb_array_elements(admin_list_resellers()) r where r->>'code' = 'AG-MOSES') = 5, 'a confirmed $25 payment gives the reseller $5');
reset role;
update licence_payments set note = 'touched' where ref = 'PP-RES-1';
select test.ok((select count(*) from reseller_earnings) = 1, 'the cut is counted once per payment');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select test.fails($$select admin_pay_reseller((select (r->>'id')::uuid from jsonb_array_elements(admin_list_resellers()) r), '')$$, 'paying a reseller needs the transaction ID');
select test.ok(admin_pay_reseller((select (r->>'id')::uuid from jsonb_array_elements(admin_list_resellers()) r), 'PP-OUT-1') = 5, 'Abel marks $5 paid to the reseller');
select test.ok(admin_set_reseller((select (c->>'id')::uuid from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'Mama Shop'), 'ag-moses') = 'AG-MOSES', 'Abel can say which reseller brought an existing client');
select test.fails($$select admin_set_reseller((select (c->>'id')::uuid from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'Mama Shop'), 'NOPE')$$, 'an unknown reseller code is refused');
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
select test.fails($$update businesses set reseller_id = null where id = my_business()$$, 'a client cannot change who brought them');
reset role;

-- ===== the console team: each person only does what their role allows =====
reset role;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000b1', 'mary@team.test'),
  ('00000000-0000-0000-0000-0000000000b2', 'james@team.test'),
  ('00000000-0000-0000-0000-0000000000b3', 'sarah@team.test');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select test.ok(console_me()->>'role' = 'owner', 'Abel is the owner of the console team');
select test.ok(admin_team_invite('{"email":"Mary@team.test","name":"Mary","role":"payments"}') is not null, 'Abel invites Mary to check payments');
select test.ok(admin_team_invite('{"email":"james@team.test","name":"James","role":"support"}') is not null, 'Abel invites James for support');
select test.ok(admin_team_invite('{"email":"sarah@team.test","name":"Sarah","role":"viewer","perms":{"clients":true,"prices":true}}') is not null, 'Abel invites Sarah to look, and lets her write notes too');
select test.fails($$select admin_team_invite('{"email":"x@team.test","role":"owner"}')$$, 'nobody can be invited as a second owner');
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000009';
select test.ok(console_me() is null, 'a stranger who signs in to the console gets nothing');
select test.fails($$select admin_list_clients()$$, 'a stranger cannot list clients');
-- Mary: payments
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select test.ok(console_me()->>'role' = 'payments', 'Mary joins the team on her first sign-in');
select test.ok(not is_admin(), 'Mary is not the product owner');
select test.ok(jsonb_array_length(admin_list_clients()) > 0, 'Mary can see the clients and their licences');
select test.fails($$select admin_create_client('{"name":"Mary Shop","owner_email":"m@shop.test"}')$$, 'Mary cannot add a client');
select test.fails($$select admin_update_client((select (c->>'id')::uuid from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'Mama Shop'), '{"licence_until":"2030-01-01"}')$$, 'Mary cannot move a paid-until date by hand');
select test.fails($$select admin_save_platform('{}')$$, 'Mary cannot change prices');
select test.fails($$select admin_team()$$, 'Mary cannot see or change the team');
select test.fails($$select admin_delete_business((select (c->>'id')::uuid from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'Mama Shop'), 'Mama Shop')$$, 'Mary cannot delete a business');
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000011';
select request_renewal('Starter', 'monthly', 'MTN MoMo', 'MP-TEAM-0001', '0886000000');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select test.ok(admin_confirm_payment((select (p->>'id')::uuid from jsonb_array_elements(admin_list_payments()) p where p->>'ref' = 'MP-TEAM-0001')) is not null, 'Mary confirms a payment and the licence moves');
-- James: support
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';
select test.ok(console_me()->>'role' = 'support', 'James joins as support');
select test.ok(admin_create_client('{"name":"James Bar","type":"bar","owner_email":"jb@bar.test"}') is not null, 'James adds a client on the free trial');
select test.fails($$select admin_create_client('{"name":"Free Pro","owner_email":"fp@shop.test","plan":"Pro","licence_until":"2030-01-01"}')$$, 'James cannot add a client on a paid plan');
select admin_update_client((select (c->>'id')::uuid from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'James Bar'), '{"contact_phone":"0777000111"}');
select test.ok((select c->>'contact_phone' from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'James Bar') = '0777000111', 'James can change a client''s phone');
select test.fails($$select admin_update_client((select (c->>'id')::uuid from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'James Bar'), '{"plan":"Pro"}')$$, 'James cannot change a plan');
select test.fails($$select admin_update_client((select (c->>'id')::uuid from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'James Bar'), '{"status":"suspended"}')$$, 'James cannot suspend a client');
select test.fails($$select admin_set_addons((select (c->>'id')::uuid from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'James Bar'), '{"watch":1}', '{"watch":1}')$$, 'James cannot give add-ons');
select test.fails($$select admin_list_payments()$$, 'James cannot see money collected');
select test.fails($$select admin_income()$$, 'James cannot see income by month');
select admin_note_action('Sent a renewal reminder', (select (c->>'id')::uuid from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'James Bar'));
select test.fails($$select admin_note_action('Deleted everything', null)$$, 'only known actions can be written in the log');
select test.fails($$select * from console_log$$, 'nobody reads the log table directly');
-- Sarah: viewer with one extra box
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b3';
select test.ok(console_me()->'perms' ? 'clients' and not (console_me()->'perms' ? 'prices'), 'Sarah gets the extra box Abel ticked, but never an owner-only power');
select admin_add_note((select (c->>'id')::uuid from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'James Bar'), 'Wants training in January');
select test.ok(jsonb_array_length(admin_client((select (c->>'id')::uuid from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'James Bar'))->'notes') = 1, 'the note is kept on the client with who wrote it');
select test.ok(jsonb_array_length(admin_list_payments()) > 0, 'a viewer sees money collected');
select test.fails($$select admin_confirm_payment(gen_random_uuid())$$, 'a viewer cannot confirm payments');
-- Abel sees who did what, and can remove people
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select test.ok(exists (select 1 from jsonb_array_elements(admin_log()) l where l->>'who' = 'Mary' and l->>'action' = 'Confirmed a payment' and l->>'detail' like '%MP-TEAM-0001%'), 'the log shows Mary confirmed the payment');
select test.ok(exists (select 1 from jsonb_array_elements(admin_log()) l where l->>'who' = 'James' and l->>'action' = 'Added a client'), 'the log shows James added a client');
select test.ok(admin_client((select (c->>'id')::uuid from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'James Bar'))->>'reminded' is not null, 'the client page shows when a reminder was sent');
select test.ok(jsonb_array_length(admin_income()) = 12, 'income by month covers 12 months');
select test.ok(jsonb_array_length(admin_team()->'people') = 4, 'Abel sees all four people on the team');
select test.fails($$select admin_team_remove('00000000-0000-0000-0000-00000000000a')$$, 'the owner cannot be removed');
select admin_team_save('00000000-0000-0000-0000-0000000000b2', '{"role":"manager"}');
select admin_team_remove('00000000-0000-0000-0000-0000000000b1');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select test.fails($$select admin_list_clients()$$, 'once removed, Mary cannot open the console at all');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';
select admin_update_client((select (c->>'id')::uuid from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'James Bar'), '{"plan":"Starter"}');
select test.ok((select c->>'plan' from jsonb_array_elements(admin_list_clients()) c where c->>'name' = 'James Bar') = 'Starter', 'James, now a manager, can change a plan');
select test.fails($$select admin_save_plans('{}', '[]')$$, 'a manager still cannot change prices');
reset role;
select test.ok(exists (select 1 from pg_proc where proname = 'admin_confirm_payment' and prosrc like '%admin_need(''payments''%'), 'console functions check the role, not only the team');

-- ===== public pages (no login) only reach the business they name =====
reset role;
set role anon;
reset request.jwt.claim.sub;
select test.fails($$select sync_changes('["orders"]')$$, 'a visitor with no login cannot ask what changed');
select test.fails($$select * from menu_items$$, 'a visitor with no login cannot read products');
select test.fails($$select admin_list_clients()$$, 'a visitor with no login cannot open the console');
reset role;
select test.ok(not exists (select 1 from pg_tables where schemaname = 'public' and not rowsecurity),
  'every table has row security switched on (so new Supabase default permissions cannot leak data)');

-- ===== self sign-up (part 34) =====
reset role;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-5e1f00000001', 'newbie@self.test'), ('00000000-0000-0000-0000-5e1f00000002', 'other@self.test');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-5e1f00000001';
select test.fails($$select start_my_business('{"name":"","type":"shop","phone":"0777123456"}')$$, 'self sign-up needs a business name');
select test.fails($$select start_my_business('{"name":"Newbie Shop","type":"spaceship","phone":"0777123456"}')$$, 'self sign-up refuses an unknown type');
select test.fails($$select start_my_business('{"name":"Newbie Shop","type":"shop","phone":"12"}')$$, 'self sign-up needs a real phone number');
select test.ok(start_my_business('{"name":"Newbie Shop","type":"salon","phone":"0777 123 456"}') = 'owner', 'a new person starts their own business and is its owner');
select test.ok((select plan = 'Trial' and type = 'salon' and source = 'self' and status = 'active' and licence_until > current_date from businesses) , 'it starts on the free trial, marked as a self sign-up');
select test.ok(start_my_business('{"name":"Second","type":"shop","phone":"0777123456"}') = 'owner' and (select count(*) from businesses) = 1, 'asking again does not make a second business');
select test.fails($$update businesses set plan = 'Pro', licence_until = current_date + 900$$, 'the new owner cannot give themselves a paid plan');
set request.jwt.claim.sub = '00000000-0000-0000-0000-5e1f00000002';
select test.fails($$select admin_client_sources()$$, 'a client cannot see the console''s sign-up list');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select test.fails($$select start_my_business('{"name":"Abel Shop","type":"shop","phone":"0777123456"}')$$, 'the console login cannot be used for a business');
reset role;
select test.ok((select count(*) from businesses where name = 'Second') = 0, 'only one business was made');

-- ===== no copies (part 35) =====
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select test.fails($$select admin_create_client('{"name":"mama shop ","type":"shop","owner_email":"OWNER1@shop.test"}')$$, 'the same client (same name and owner email) cannot be added twice');
reset role;

-- ===== licence code (part 36) =====
select test.ok((select count(*) from businesses where licence_code is null) = 0 and (select count(distinct licence_code) = count(*) from businesses), 'every client has its own licence code');
select test.ok((select bool_and(licence_code ~ '^LL-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$') from businesses), 'licence codes look like LL-XXXX-XXXX-XXXX');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
select test.ok((select licence_code from businesses) is not null, 'the client can read its own licence code');
update businesses set licence_code = 'LL-HACK-HACK-HACK', settings = settings;
select test.ok((select licence_code from businesses) <> 'LL-HACK-HACK-HACK', 'the client cannot change its licence code');
select test.fails($$select admin_licence_codes()$$, 'a client cannot list other clients'' codes');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select test.ok((select count(*) from jsonb_object_keys(admin_licence_codes())) >= 3, 'the console lists every client''s licence code');
select test.ok(admin_create_client('{"name":"Code Check Shop","type":"shop","owner_email":"codecheck@shop.test"}') is not null, 'a client added after part 36…');
reset role;
select test.ok((select licence_code from businesses where name = 'Code Check Shop') ~ '^LL-', '…gets a licence code at once');
select 'ALL DATABASE TESTS PASSED' as result;
