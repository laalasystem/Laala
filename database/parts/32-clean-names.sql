-- LaaLa · part 32 (December 2026): plain names for "the business itself" and "its events brand" on
-- quotations, invoices and events ('main' and 'events'; older rows said 'cg' and 'bailey').
-- The customer pages (order, book a table, rooms, rewards club, feedback) now get the business's own logo
-- and colour from public_menu, public_rooms and club_info (parts 3, 6 and 7). Safe to run again.

alter table documents alter column brand set default 'main';
alter table events alter column brand set default 'events';
update documents set brand = 'main' where brand = 'cg';
update documents set brand = 'events' where brand = 'bailey';
update events set brand = 'main' where brand = 'cg';
update events set brand = 'events' where brand = 'bailey';

-- the events brand's details move from settings.bailey to settings.events_brand
update businesses set settings = (settings - 'bailey') || jsonb_build_object('events_brand', settings->'bailey')
  where settings ? 'bailey' and not settings ? 'events_brand';
update businesses set settings = settings - 'bailey' where settings ? 'bailey';

-- staff ID numbers all start ST- (cards printed by the older app said CG-)
update staff set staff_no = 'ST-' || substring(staff_no from 4) where staff_no like 'CG-%'
  and not exists (select 1 from staff s2 where s2.business_id = staff.business_id and s2.staff_no = 'ST-' || substring(staff.staff_no from 4));

select 'Part 32 done' as result;
