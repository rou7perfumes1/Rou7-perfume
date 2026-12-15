-- A storefront order can no longer carry the retired pick-your-own gift box. Rolled back at the end.
begin;
do $$
declare
  items jsonb := '[{"id":"5643bd83-8f44-45b8-adc4-ff480a7581c8","qty":1,"selectedSize":"10 مل"}]';
  box jsonb;
  r jsonb;
  code text;
begin
  box := jsonb_build_array(jsonb_build_object('is_custom_box', 'true', 'tier_id', 4, 'qty', 1,
    'perfume_ids', jsonb_build_array('5643bd83-8f44-45b8-adc4-ff480a7581c8', '5643bd83-8f44-45b8-adc4-ff480a7581c8',
      '5643bd83-8f44-45b8-adc4-ff480a7581c8', '5643bd83-8f44-45b8-adc4-ff480a7581c8')));
  begin
    r := public.create_public_order('Box Test', '01000000011', '1 شارع التجربة', box);
    code := coalesce(r->>'error', 'placed ' || coalesce(r->>'order_number', '?'));
  exception when others then code := sqlerrm;
  end;
  assert code = 'INVALID_PRODUCT', 'custom box refused: ' || code;
  assert not exists (select 1 from public.orders where customer_name = 'Box Test'), 'no box order row';

  r := public.create_public_order('Plain Test', '01000000012', '1 شارع التجربة', items);
  assert r->>'order_number' is not null, 'normal order still placed: ' || r::text;
  raise notice 'CUSTOM_BOX_DB_OK';
end $$;
rollback;
