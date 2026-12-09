-- Put every perfume price back as it was before 20261209040000_price_raise_5.
-- Note: any price or notes edit made in the admin after the raise is overwritten too.
begin;
update public.products p
set price = b.price, notes = b.notes
from backup_20261209.product_prices b
where p.id = b.id;
drop table backup_20261209.product_prices;
delete from supabase_migrations.schema_migrations where version = '20261209040000' or name = 'price_raise_5';
commit;
