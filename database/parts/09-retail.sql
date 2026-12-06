-- BizDesk · Phase 2 (Dec 2026): shops, pharmacies and clothing stores. Safe to run again.
-- Clothing stores (boutiques) become a business type.
alter table businesses drop constraint if exists businesses_type_check;
alter table businesses add constraint businesses_type_check check (type in ('restaurant','bar','lodge','hotel','shop','supermarket','pharmacy','boutique'));

-- Stock moves can belong to a batch with an expiry date (pharmacy), or to a size and colour (boutique),
-- and remember the sale they came from so a voided sale puts back exactly what it took.
alter table stock_moves add column if not exists batch text,
                        add column if not exists expiry date,
                        add column if not exists variant text,
                        add column if not exists order_id uuid;
create index if not exists stock_moves_item on stock_moves (business_id, stock_item_id);

-- Products: sizes and colours, and "needs a prescription".
alter table menu_items add column if not exists variants jsonb,           -- {"sizes": ["S","M"], "colours": ["Red","Blue"]}
                       add column if not exists rx boolean not null default false,
                       add column if not exists cost numeric;
-- The size and colour sold on a bill line ("Red / M").
alter table order_items add column if not exists variant text;
-- Prescriptions recorded with a pharmacy sale: [{item, doctor, patient, note, photo}].
alter table orders add column if not exists rx jsonb;
