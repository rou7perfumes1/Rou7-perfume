-- Rollback of 20261209050000_welcome_offer: phone-only signups are deleted (their numbers go with them).
begin;
delete from public.coupons where code = 'WELCOME5';
revoke insert (phone, offers_consent, source) on public.newsletter from anon;
drop policy rou7_newsletter_signup on public.newsletter;
create policy rou7_newsletter_signup on public.newsletter as permissive for insert to anon
  with check (((email is not null) and ((length(email) >= 3) and (length(email) <= 254))));
delete from public.newsletter where email is null;
alter table public.newsletter
  drop constraint newsletter_contact_check,
  drop constraint newsletter_source_check,
  drop constraint newsletter_phone_check,
  drop constraint newsletter_phone_key,
  drop column source,
  drop column offers_consent,
  drop column phone,
  alter column email set not null;
delete from supabase_migrations.schema_migrations where version = '20261209050000' or name = 'welcome_offer';
commit;
