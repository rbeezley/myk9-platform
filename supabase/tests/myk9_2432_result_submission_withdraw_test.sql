-- MYK9-2432: undo "Mark as submitted" with a kept reason (withdraw_result_submission).
--
-- Pins:
--   1. anon cannot execute the function at all;
--   2. a secretary of another club is refused, and the row is untouched;
--   3. a blank reason is refused;
--   4. an emailed ('sent') record is refused;
--   5. the show's secretary undoes a 'submitted' record: withdrawn_at, withdrawn_by (the
--      secretary's people.id, never auth.uid()) and the trimmed reason are all set;
--   6. a second undo of the same record is refused;
--   7. a direct UPDATE by the secretary changes nothing (no UPDATE policy);
--   8. the all-or-none CHECK refuses a partial or blank-reason withdrawal written as the owner.
--
-- Run with psql -X -v ON_ERROR_STOP=1 against a migrated database; fixtures roll back.
-- Runs in CI (scripts/qa/run-behavioral-sql-tests.sh).

begin;

insert into public.roles (id, name, description, is_system)
values ('00000000-0000-0000-0000-000002432801', 'secretary', 'MYK9-2432 fixture', true)
on conflict (name) do nothing;

insert into public.clubs (id, name)
values
  ('00000000-0000-0000-0000-000002432001', 'MYK9-2432 Club'),
  ('00000000-0000-0000-0000-000002432002', 'MYK9-2432 Other Club');

insert into public.shows (id, name, organization, start_date, end_date, club_id, status)
values ('00000000-0000-0000-0000-000002432011', 'MYK9-2432 Show', 'AKC',
  current_date - 5, current_date - 4, '00000000-0000-0000-0000-000002432001', 'completed');

insert into public.people (id, first_name, last_name, auth_user_id)
values
  ('00000000-0000-0000-0000-000002432051', 'MYK9-2432', 'Secretary',
    '00000000-0000-0000-0000-000002432151'),
  ('00000000-0000-0000-0000-000002432052', 'MYK9-2432', 'Other Secretary',
    '00000000-0000-0000-0000-000002432152');

insert into public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
select p.person_id, r.id, p.club_id, true, p.auth_user_id
from public.roles r
cross join (values
  ('00000000-0000-0000-0000-000002432051'::uuid, '00000000-0000-0000-0000-000002432001'::uuid,
    '00000000-0000-0000-0000-000002432151'::uuid),
  ('00000000-0000-0000-0000-000002432052'::uuid, '00000000-0000-0000-0000-000002432002'::uuid,
    '00000000-0000-0000-0000-000002432152'::uuid)
) as p(person_id, club_id, auth_user_id)
where r.name = 'secretary';

insert into public.result_submissions (id, show_id, organization, sport_type, status)
values
  ('00000000-0000-0000-0000-000002432061', '00000000-0000-0000-0000-000002432011', 'AKC',
    'scent_work', 'submitted'),
  ('00000000-0000-0000-0000-000002432062', '00000000-0000-0000-0000-000002432011', 'AKC',
    'scent_work', 'sent'),
  ('00000000-0000-0000-0000-000002432063', '00000000-0000-0000-0000-000002432011', 'UKC',
    'scent_work', 'submitted');

create function pg_temp.act_as(p_sub text) returns void language sql as $f$
  select set_config('request.jwt.claim.sub', p_sub, true);
  select set_config('request.jwt.claims',
    json_build_object('sub', p_sub, 'role', 'authenticated', 'app_metadata', '{}'::json)::text,
    true);
$f$;

-- 1. anon cannot execute the function: no EXECUTE privilege, and the call is refused.
do $$
begin
  if has_function_privilege('anon', 'public.withdraw_result_submission(uuid,text)', 'EXECUTE') then
    raise exception 'FAIL anon holds EXECUTE on withdraw_result_submission';
  end if;
  if has_function_privilege('public', 'public.withdraw_result_submission(uuid,text)', 'EXECUTE') then
    raise exception 'FAIL PUBLIC holds EXECUTE on withdraw_result_submission';
  end if;
  if not has_function_privilege('authenticated', 'public.withdraw_result_submission(uuid,text)',
      'EXECUTE') then
    raise exception 'FAIL authenticated lacks EXECUTE on withdraw_result_submission';
  end if;
  raise notice 'PASS anon and PUBLIC hold no EXECUTE; authenticated does';
end;
$$;
set local role anon;
do $$
begin
  perform public.withdraw_result_submission(
    '00000000-0000-0000-0000-000002432061', 'anon should not get here');
  raise exception 'FAIL anon executed withdraw_result_submission';
exception
  when insufficient_privilege then
    raise notice 'PASS anon cannot execute withdraw_result_submission';
end;
$$;
reset role;

-- 2. A secretary of another club is refused.
select pg_temp.act_as('00000000-0000-0000-0000-000002432152');
set local role authenticated;
do $$
begin
  perform public.withdraw_result_submission(
    '00000000-0000-0000-0000-000002432061', 'Not my show');
  raise exception 'FAIL another club''s secretary undid the record';
exception
  when insufficient_privilege then
    raise notice 'PASS a secretary of another club is refused';
end;
$$;
reset role;
do $$
begin
  if (select withdrawn_at from public.result_submissions
      where id = '00000000-0000-0000-0000-000002432061') is not null then
    raise exception 'FAIL the refused undo changed the row';
  end if;
end;
$$;

-- 3. A blank reason is refused, even from the show's secretary.
select pg_temp.act_as('00000000-0000-0000-0000-000002432151');
set local role authenticated;
do $$
begin
  perform public.withdraw_result_submission('00000000-0000-0000-0000-000002432061', '   ');
  raise exception 'FAIL a blank reason was accepted';
exception
  when invalid_parameter_value then
    raise notice 'PASS a blank reason is refused';
end;
$$;
do $$
begin
  perform public.withdraw_result_submission('00000000-0000-0000-0000-000002432061', null);
  raise exception 'FAIL a null reason was accepted';
exception
  when invalid_parameter_value then
    raise notice 'PASS a null reason is refused';
end;
$$;

-- 4. An emailed file reached the registry and cannot be undone here.
do $$
begin
  perform public.withdraw_result_submission(
    '00000000-0000-0000-0000-000002432062', 'Emailed by mistake');
  raise exception 'FAIL a sent record was undone';
exception
  when invalid_parameter_value then
    raise notice 'PASS a sent record is refused';
end;
$$;

-- 5. The show's secretary undoes a 'submitted' record with a reason.
select public.withdraw_result_submission(
  '00000000-0000-0000-0000-000002432061', '  Tapped the wrong show  ');
reset role;
do $$
declare
  v_row public.result_submissions;
begin
  select * into v_row from public.result_submissions
   where id = '00000000-0000-0000-0000-000002432061';
  if v_row.withdrawn_at is null then
    raise exception 'FAIL withdrawn_at not set';
  end if;
  if v_row.withdrawn_by is distinct from '00000000-0000-0000-0000-000002432051'::uuid then
    raise exception 'FAIL withdrawn_by is % (want the secretary''s people.id)', v_row.withdrawn_by;
  end if;
  if v_row.withdrawn_reason is distinct from 'Tapped the wrong show' then
    raise exception 'FAIL withdrawn_reason is %', v_row.withdrawn_reason;
  end if;
  if v_row.status is distinct from 'submitted' then
    raise exception 'FAIL the undo changed the status to %', v_row.status;
  end if;
  raise notice 'PASS the secretary undoes a submitted record, and who, when and why are kept';
end;
$$;

-- 6. A second undo of the same record is refused.
select pg_temp.act_as('00000000-0000-0000-0000-000002432151');
set local role authenticated;
do $$
begin
  perform public.withdraw_result_submission(
    '00000000-0000-0000-0000-000002432061', 'Again');
  raise exception 'FAIL a record was undone twice';
exception
  when object_not_in_prerequisite_state then
    raise notice 'PASS a second undo is refused';
end;
$$;

-- 7. A direct UPDATE changes nothing: the RPC is the only write path.
do $$
declare
  v_rows int;
begin
  update public.result_submissions
     set withdrawn_at = now(),
         withdrawn_by = '00000000-0000-0000-0000-000002432051',
         withdrawn_reason = 'Direct write'
   where id = '00000000-0000-0000-0000-000002432063';
  get diagnostics v_rows = row_count;
  if v_rows <> 0 then
    raise exception 'FAIL a direct UPDATE changed % rows', v_rows;
  end if;
  raise notice 'PASS a direct UPDATE by the secretary changes nothing';
exception
  when insufficient_privilege then
    raise notice 'PASS a direct UPDATE by the secretary is refused';
end;
$$;

-- 7b. A new record cannot be inserted already undone (it would name any person as withdrawn_by).
do $$
begin
  insert into public.result_submissions
    (id, show_id, organization, sport_type, status, withdrawn_at, withdrawn_by, withdrawn_reason)
  values
    ('00000000-0000-0000-0000-000002432064', '00000000-0000-0000-0000-000002432011', 'AKC',
      'scent_work', 'submitted', now(), '00000000-0000-0000-0000-000002432051', 'Forged');
  raise exception 'FAIL a record was inserted already undone';
exception
  when insufficient_privilege then
    raise notice 'PASS a record cannot be inserted already undone';
end;
$$;
reset role;

-- 8. The columns are all set or all null, and a set reason is never blank.
do $$
begin
  update public.result_submissions set withdrawn_at = now()
   where id = '00000000-0000-0000-0000-000002432063';
  raise exception 'FAIL a withdrawal with no who or why was stored';
exception
  when check_violation then
    raise notice 'PASS withdrawn_at alone is refused';
end;
$$;
do $$
begin
  update public.result_submissions
     set withdrawn_at = now(),
         withdrawn_by = '00000000-0000-0000-0000-000002432051',
         withdrawn_reason = ' '
   where id = '00000000-0000-0000-0000-000002432063';
  raise exception 'FAIL a blank stored reason was accepted';
exception
  when check_violation then
    raise notice 'PASS a blank stored reason is refused';
end;
$$;
do $$
begin
  update public.result_submissions
     set withdrawn_reason = null
   where id = '00000000-0000-0000-0000-000002432061';
  raise exception 'FAIL a withdrawal with its reason removed was stored';
exception
  when check_violation then
    raise notice 'PASS clearing only the reason is refused';
end;
$$;

rollback;
