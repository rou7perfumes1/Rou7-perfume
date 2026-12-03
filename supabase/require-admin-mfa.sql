-- Apply after each administrator completes enrollment and a fresh two-step sign-in.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '10s';

do $$
declare
  administrator_count integer;
  enrolled_count integer;
begin
  select count(*), count(*) filter (
    where exists (
      select 1 from auth.mfa_factors f
      where f.user_id = u.id and f.factor_type = 'totp' and f.status = 'verified'
    )
  )
  into administrator_count, enrolled_count
  from auth.users u
  where lower(u.raw_app_meta_data ->> 'role') = 'admin'
     or exists (
       select 1
       from jsonb_array_elements_text(
         case when jsonb_typeof(u.raw_app_meta_data -> 'roles') = 'array'
              then u.raw_app_meta_data -> 'roles'
              else '[]'::jsonb end
       ) role_entry(name)
       where lower(role_entry.name) = 'admin'
     );

  if administrator_count = 0 or enrolled_count <> administrator_count then
    raise exception 'Verify a TOTP factor for every administrator before enforcing two-step access.';
  end if;
end
$$;

create or replace function public.is_rooh_admin()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'aal' = 'aal2', false)
    and (
      coalesce(lower(auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false)
      or exists (
        select 1
        from jsonb_array_elements_text(
          case when jsonb_typeof(auth.jwt() -> 'app_metadata' -> 'roles') = 'array'
               then auth.jwt() -> 'app_metadata' -> 'roles'
               else '[]'::jsonb end
        ) role_entry(name)
        where lower(role_entry.name) = 'admin'
      )
    );
$$;

commit;
