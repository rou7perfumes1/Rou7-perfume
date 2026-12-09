-- Welcome offer: the storefront popup collects a phone number (with or without consent to offers)
-- and shows the shared code WELCOME5. Rollback in supabase/rollback/20261209050000_welcome_offer.down.sql.

alter table public.newsletter
  alter column email drop not null,
  add column phone text,
  add column offers_consent boolean not null default false,
  add column source text,
  add constraint newsletter_phone_key unique (phone),
  add constraint newsletter_phone_check check (phone is null or phone ~ '^01[0125][0-9]{8}$'),
  add constraint newsletter_source_check check (source is null or length(source) <= 200),
  add constraint newsletter_contact_check check (email is not null or phone is not null);

drop policy rou7_newsletter_signup on public.newsletter;
create policy rou7_newsletter_signup on public.newsletter as permissive for insert to anon
  with check (
    (email is not null and length(email) between 3 and 254)
    or (email is null and phone is not null)
  );
grant insert (email, phone, offers_consent, source) on public.newsletter to anon;

insert into public.coupons (code, kind, value, max_uses_per_phone, is_active, note)
values ('WELCOME5', 'percent', 5, 1, true, 'Welcome popup: 5% off the first order, once per phone')
on conflict (code) do nothing;
