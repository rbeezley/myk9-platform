-- MYK9-3444: code sends are capped, the platform cap alerts, a code is checked a
-- bounded number of times, and no client role can reach either. Rolls back.

begin;

insert into auth.users (id, email)
values ('00000000-0000-0000-0000-000034440001', 'myk9-3444@example.test');

do $$
begin
  if not has_function_privilege('service_role', 'public.claim_sms_code_send(uuid,text)', 'EXECUTE')
     or not has_function_privilege(
       'service_role', 'public.confirm_sms_opt_in_code(uuid,text,text)', 'EXECUTE')
  then
    raise exception 'FAIL service_role cannot run the code functions';
  end if;
  if has_function_privilege('anon', 'public.claim_sms_code_send(uuid,text)', 'EXECUTE')
     or has_function_privilege(
       'anon', 'public.confirm_sms_opt_in_code(uuid,text,text)', 'EXECUTE')
  then
    raise exception 'FAIL anon can run the code functions';
  end if;
  if not exists (select 1 from cron.job where jobname = 'sms-opt-in-code-cleanup') then
    raise exception 'FAIL expired codes are never removed';
  end if;
end $$;

set local role authenticated;
do $$
begin
  begin
    perform public.claim_sms_code_send('00000000-0000-0000-0000-000034440001', '+12105550144');
    raise exception 'FAIL authenticated could claim a code send';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.confirm_sms_opt_in_code(
      '00000000-0000-0000-0000-000034440001', '+12105550144', 'x');
    raise exception 'FAIL authenticated could check a code';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.sms_opt_in_codes;
    raise exception 'FAIL authenticated could read pending codes';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

delete from public.sms_opt_in_attempts;

do $$
declare
  v_user constant uuid := '00000000-0000-0000-0000-000034440001';
  v_phone constant text := '+12105550144';
  v_answer text;
  v_status text;
begin
  -- Ten-minute window: a fourth send to one number is refused.
  insert into public.sms_opt_in_attempts (auth_user_id, phone_e164)
  select gen_random_uuid(), v_phone from generate_series(1, 3);
  v_answer := public.claim_sms_code_send(v_user, v_phone);
  if v_answer IS DISTINCT FROM 'too_soon' then raise exception 'FAIL fourth send answered %', v_answer; end if;
  delete from public.sms_opt_in_attempts;

  -- Ten-minute window per account, across different numbers.
  insert into public.sms_opt_in_attempts (auth_user_id, phone_e164)
  select v_user, '+1210555' || (2000 + n) from generate_series(1, 3) n;
  v_answer := public.claim_sms_code_send(v_user, v_phone);
  if v_answer IS DISTINCT FROM 'too_soon' then raise exception 'FAIL fourth account send answered %', v_answer; end if;
  delete from public.sms_opt_in_attempts;

  -- Per-account daily cap: four earlier today allow one more, five do not.
  insert into public.sms_opt_in_attempts (auth_user_id, phone_e164, attempted_at)
  select v_user, '+1210555' || (1000 + n), now() - interval '2 hours'
  from generate_series(1, 4) n;
  v_answer := public.claim_sms_code_send(v_user, v_phone);
  if v_answer IS DISTINCT FROM 'ok' then raise exception 'FAIL fifth send answered %', v_answer; end if;
  v_answer := public.claim_sms_code_send(v_user, v_phone);
  if v_answer IS DISTINCT FROM 'account_daily_cap' then
    raise exception 'FAIL sixth send answered %', v_answer;
  end if;

  -- Platform cap: the 200th send goes out and alerts; the next is refused.
  delete from public.sms_opt_in_attempts;
  insert into public.sms_opt_in_attempts (auth_user_id, phone_e164, attempted_at)
  select gen_random_uuid(), '+1310555' || (1000 + n), now() - interval '2 hours'
  from generate_series(1, 199) n;
  v_answer := public.claim_sms_code_send(v_user, v_phone);
  if v_answer IS DISTINCT FROM 'ok' then raise exception 'FAIL 200th send answered %', v_answer; end if;
  if (select count(*) from public.operator_alerts
      where source = 'sms-opt-in' and resolved_at is null) IS DISTINCT FROM 1 then
    raise exception 'FAIL the 200th send did not raise the platform-cap alert';
  end if;
  v_answer := public.claim_sms_code_send(v_user, v_phone);
  if v_answer IS DISTINCT FROM 'platform_daily_cap' then
    raise exception 'FAIL platform cap answered %', v_answer;
  end if;

  -- Five wrong guesses lock the code, even against the right one afterwards.
  insert into public.sms_opt_in_codes
    (auth_user_id, phone_e164, code_hash, consent_text_version, opt_in_source, expires_at)
  values (v_user, v_phone, 'right', 'sms-consent-v1', 'account-settings',
          now() + interval '10 minutes');
  for i in 1..4 loop
    v_status := public.confirm_sms_opt_in_code(v_user, v_phone, 'wrong') ->> 'status';
    if v_status IS DISTINCT FROM 'wrong' then raise exception 'FAIL guess % answered %', i, v_status; end if;
  end loop;
  v_status := public.confirm_sms_opt_in_code(v_user, v_phone, 'wrong') ->> 'status';
  if v_status IS DISTINCT FROM 'expired' then raise exception 'FAIL last guess answered %', v_status; end if;
  v_status := public.confirm_sms_opt_in_code(v_user, v_phone, 'right') ->> 'status';
  if v_status IS DISTINCT FROM 'expired' then raise exception 'FAIL locked code answered %', v_status; end if;

  -- A right code works once, only for its own number and only before it expires.
  update public.sms_opt_in_codes set attempts = 0 where auth_user_id = v_user;
  v_status := public.confirm_sms_opt_in_code(v_user, '+12105550199', 'right') ->> 'status';
  if v_status IS DISTINCT FROM 'expired' then raise exception 'FAIL other number answered %', v_status; end if;
  v_status := public.confirm_sms_opt_in_code(v_user, v_phone, 'right') ->> 'status';
  if v_status IS DISTINCT FROM 'ok' then raise exception 'FAIL right code answered %', v_status; end if;
  v_status := public.confirm_sms_opt_in_code(v_user, v_phone, 'right') ->> 'status';
  if v_status IS DISTINCT FROM 'expired' then raise exception 'FAIL reused code answered %', v_status; end if;

  insert into public.sms_opt_in_codes
    (auth_user_id, phone_e164, code_hash, consent_text_version, opt_in_source, expires_at)
  values (v_user, v_phone, 'right', 'sms-consent-v1', 'account-settings',
          now() - interval '1 second');
  v_status := public.confirm_sms_opt_in_code(v_user, v_phone, 'right') ->> 'status';
  if v_status IS DISTINCT FROM 'expired' then raise exception 'FAIL expired code answered %', v_status; end if;
end $$;

rollback;
