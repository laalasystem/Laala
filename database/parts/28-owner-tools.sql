-- Part 28: owner tools (December 2026). Safe to run again.
--  * Owner watch: a part ("watch") that shows cancelled sales, removed items, discounts, money given back,
--    short tills and other risky actions by staff. In the Business and Pro plans, and an add-on for Starter.
--  * A photo of the receipt for money paid out of the drawer (expenses.photo, a small JPEG picture).
--  * When a customer who owes was last reminded on WhatsApp (customers.reminded_at).

alter table expenses add column if not exists photo text;
alter table customers add column if not exists reminded_at timestamptz;

-- Put "watch" into the Business and Pro plans (only if the product owner has not already placed it).
update platform_settings s set plans = (
  select jsonb_object_agg(k, case when k in ('Business', 'Pro') and not (v->'features') ? 'watch'
                                  then jsonb_set(v, '{features}', (v->'features') || '["watch"]'::jsonb) else v end)
  from jsonb_each(s.plans) e(k, v))
where s.id = 1 and not exists (select 1 from jsonb_each(s.plans) e(k, v) where (v->'features') ? 'watch');

-- Offer it as an add-on (US$3 a month) for Starter, unless the product owner already has one with that key.
update platform_settings set addons = addons || '[{"key":"watch","label":"Owner watch: theft and void alerts","price":3,"features":["watch"],"on":true}]'::jsonb
where id = 1 and not exists (select 1 from jsonb_array_elements(addons) a where a->>'key' = 'watch');
