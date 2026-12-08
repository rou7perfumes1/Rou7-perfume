-- LOCAL ONLY test admin for the new /admin (never used on production: seeds run only on `npx supabase db reset`).
-- Sign in at http://localhost:5173/admin/ with:
--   email:    admin@rou7.test
--   password: local-oWBRlIW9IwcB
--   TOTP:     node scripts/local-totp.mjs   (prints the current 6-digit code for the secret below)
-- local-totp-secret: PNUBYMAK3EERA2KWLVJS
do $$
declare uid uuid := '00000000-0000-4000-8000-00000000ad01';
begin
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change, email_change_token_current, phone_change, phone_change_token, reauthentication_token)
  values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', 'admin@rou7.test',
    extensions.crypt('local-oWBRlIW9IwcB', extensions.gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"],"role":"admin"}', '{}', now(), now(), '', '', '', '', '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, provider, identity_data, created_at, updated_at, last_sign_in_at)
  values (gen_random_uuid(), uid, uid::text, 'email', jsonb_build_object('sub', uid::text, 'email', 'admin@rou7.test', 'email_verified', true), now(), now(), now());
  insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret)
  values ('00000000-0000-4000-8000-00000000ad02', uid, 'local', 'totp', 'verified', now(), now(), 'PNUBYMAK3EERA2KWLVJS');
end $$;
