-- DEV ONLY: decant sizes, source bottles and packaging so phase 2 can be tried locally.
-- Black Cavalier Emerald gets 10 ml and 5 ml decants and two source bottles (FIFO: A then B).
update public.products
set notes = jsonb_set(public.rooh_safe_jsonb(notes), '{sizes}', public.rooh_safe_jsonb(notes) -> 'sizes'
  || '[{"size":"10 مل","price":400},{"size":"5 مل","price":220}]'::jsonb)::text
where id = '5643bd83-8f44-45b8-adc4-ff480a7581c8';
insert into public.source_bottles (product_id, original_ml, remaining_ml, purchase_price, purchased_at, batch, supplier) values
  ('5643bd83-8f44-45b8-adc4-ff480a7581c8', 100, 18, 1500, '2026-10-01', 'A-2026-10', 'تجربة'),
  ('5643bd83-8f44-45b8-adc4-ff480a7581c8', 100, 100, 1600, '2026-11-20', 'B-2026-11', 'تجربة');
insert into public.packaging_items (name, kind, unit_cost, stock_qty, low_stock_qty) values
  ('فيال 5 مل', 'vial', 8, 40, 10), ('فيال 10 مل', 'vial', 12, 40, 10),
  ('ستيكر', 'sticker', 1.5, 200, 30), ('علبة إزازة كاملة', 'box', 25, 20, 5);
insert into public.packaging_rules (variant_kind, size_ml, packaging_item_id, qty)
select 'decant', 5, id, 1 from public.packaging_items where name = 'فيال 5 مل'
union all select 'decant', 10, id, 1 from public.packaging_items where name = 'فيال 10 مل'
union all select 'decant', null, id, 1 from public.packaging_items where name = 'ستيكر'
union all select 'full', null, id, 1 from public.packaging_items where name = 'علبة إزازة كاملة';
