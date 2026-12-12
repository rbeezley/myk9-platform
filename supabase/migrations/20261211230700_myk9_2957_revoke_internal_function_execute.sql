-- MYK9-2957 -- internal SECURITY DEFINER functions are no longer callable by signed-in sessions.
--
-- The 2026-07-12 sweep (20260712140000_revoke_anon_function_execute) re-granted `authenticated`
-- on every function anon could run, on the assumption that each checks its caller. These five do
-- not, and anonymous sign-ins (the ringside passcode flow) run as `authenticated`, so anyone could
-- call them through /rest/v1/rpc:
--
--   * cleanup_stale_ringside_anon_users(interval, interval, interval): the nightly cleanup takes its
--     age limits as arguments. Zero-length limits delete every anonymous user, which signs every
--     judge and steward passcode device out mid-show.
--   * _hash_passcode(text): an HMAC oracle with the passcode pepper.
--   * _random_role_code(text), _generate_unique_role_code(text): passcode generators.
--   * get_club_show_manager_ids(uuid): lists any club's secretary account ids.
--
-- Callers checked against production on 2026-12-11: no RLS policy, edge function or client code
-- calls any of them. Their SQL callers (insert_show_passcodes, regenerate_show_passcodes,
-- regenerate_judge_passcode, _sync_judge_passcode, validate_passcode and
-- _generate_unique_role_code itself) are SECURITY DEFINER and owned by postgres, so they run with
-- the owner's EXECUTE and are unaffected. The pg_cron job cleanup-ringside-anon runs as postgres,
-- the owner, which needs no grant. service_role keeps EXECUTE on all five.
--
-- Pinned by supabase/tests/myk9_2957_internal_function_grants_test.sql.

begin;

revoke execute on function public.cleanup_stale_ringside_anon_users(interval, interval, interval) from public, anon, authenticated;
revoke execute on function public._hash_passcode(text) from public, anon, authenticated;
revoke execute on function public._random_role_code(text) from public, anon, authenticated;
revoke execute on function public._generate_unique_role_code(text) from public, anon, authenticated;
revoke execute on function public.get_club_show_manager_ids(uuid) from public, anon, authenticated;

grant execute on function public.cleanup_stale_ringside_anon_users(interval, interval, interval) to service_role;
grant execute on function public._hash_passcode(text) to service_role;
grant execute on function public._random_role_code(text) to service_role;
grant execute on function public._generate_unique_role_code(text) to service_role;
grant execute on function public.get_club_show_manager_ids(uuid) to service_role;

notify pgrst, 'reload schema';

commit;
