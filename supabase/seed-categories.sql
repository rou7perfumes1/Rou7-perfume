-- DEV ONLY: sample category tree so category pages and filters can be tested locally.
insert into public.categories (slug, name_ar, name_en, sort_order) values
  ('oriental', 'عطور شرقية', 'Oriental', 1),
  ('fresh', 'عطور منعشة', 'Fresh', 2),
  ('floral-sweet', 'زهري وحلو', 'Floral & Sweet', 3),
  ('musk', 'مسك', 'Musk', 4);
insert into public.categories (slug, name_ar, name_en, parent_id, sort_order)
select 'oud', 'عود', 'Oud', id, 1 from public.categories where slug = 'oriental';

insert into public.product_categories (product_id, category_id)
select p.id, c.id from public.products p join public.categories c on c.slug = case
  when p.family in ('Woody', 'Amber', 'Warm Spicy', 'Smoky', 'Tobacco') then 'oriental'
  when p.family in ('Fresh', 'Citrus', 'Aromatic') then 'fresh'
  when p.family in ('Floral', 'Fruity', 'Powdery', 'Vanilla') then 'floral-sweet'
  when p.family = 'Musky' then 'musk' end
on conflict do nothing;
insert into public.product_categories (product_id, category_id)
select p.id, c.id from public.products p, public.categories c
where c.slug = 'oud' and (p.name like '%عود%' or p.latin ilike '%oud%' or p.notes ilike '%oud%')
on conflict do nothing;
