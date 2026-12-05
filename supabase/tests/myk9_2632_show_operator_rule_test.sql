-- MYK9-2632 (plan-one-rule-one-place, Rule 3, phase 3a): one server rule for "staff on this
-- show", and recording money needs a secretary of THIS show's club.
-- Behavioural contract for 20261205050300_myk9_2632_show_operator_rule.sql.
--
-- People (Club X runs show X1, Club Y runs show Y1):
--   mixed     club admin of X (club-wide) AND secretary of Y (club-wide): the plan's case
--   secX      secretary of X (club-wide)
--   adminX    club admin of X, no secretary role
--   pinned    secretary of X pinned to show X1 (R3-b: does not count)
--   expired   secretary of X whose grant expired
--   site      site admin
--   trialX    club-wide trial_secretary of X (owner decision 2026-12-05: does not operate)
--
--   1. mixed manages X1 (can_manage_show, is_show_office_manager) but does not operate it:
--      is_show_operator and can_record_show_payment are false, record_enrollment_payment and
--      mark_enrollment_paid_online refuse 42501, and a hand change of an X1 form's
--      payment_status refuses 42501 with HINT payment_status_not_allowed. On Y1 mixed operates.
--   2. Moving a form to another show needs the operator right on BOTH shows, with or without
--      a status change: mixed moving an X1 form to Y1 is refused, and so is secX moving her own
--      Y1 form to X1.
--   7. The money columns (paid_amount and the refund columns) follow the same rule: the guard's
--      body uses is_show_operator, not has_role('secretary'). Its postgres-session bypass means
--      psql cannot exercise the refusal itself here; the source check pins it.
--   3. secX and site keep every right on X1; adminX keeps staff rights but does not record money
--      (as before this migration); pinned and expired get neither operator nor money rights.
--   4. is_show_office_manager answers as can_manage_show for every person and show.
--   5. A secretary of X who is an exhibitor at Y1 can no longer hand-set the status of her own
--      Y1 form (was allowed: has_role('secretary') took no club).
--   6. show_payments_select (now a set): mixed and adminX read X1's ledger row, secX does not
--      read Y1's.
--
-- Run with psql -X -v ON_ERROR_STOP=1 against a migrated database; fixtures roll back.

begin;

insert into public.roles (id, name, description, is_system) values
  ('00000000-0000-0000-0000-000002632901', 'secretary', 'MYK9-2632 fixture', true),
  ('00000000-0000-0000-0000-000002632902', 'club_admin', 'MYK9-2632 fixture', true),
  ('00000000-0000-0000-0000-000002632903', 'site_admin', 'MYK9-2632 fixture', true),
  ('00000000-0000-0000-0000-000002632904', 'trial_secretary', 'MYK9-2632 fixture', true)
on conflict (name) do nothing;

insert into public.clubs (id, name) values
  ('00000000-0000-0000-0000-000002632001', 'MYK9-2632 Club X'),
  ('00000000-0000-0000-0000-000002632002', 'MYK9-2632 Club Y');

insert into public.shows (id, name, organization, start_date, end_date, club_id, status,
                          accept_check_payments, accept_cash_payments) values
  ('00000000-0000-0000-0000-000002632011', 'MYK9-2632 X1', 'AKC',
   current_date + 10, current_date + 11, '00000000-0000-0000-0000-000002632001', 'published', true, true),
  ('00000000-0000-0000-0000-000002632012', 'MYK9-2632 Y1', 'AKC',
   current_date + 10, current_date + 11, '00000000-0000-0000-0000-000002632002', 'published', true, true);

-- 051..056 the staff above; 061..063 exhibitors.
insert into public.people (id, first_name, last_name, auth_user_id) values
  ('00000000-0000-0000-0000-000002632051', 'Mixed', 'Staff', '00000000-0000-0000-0000-000002632151'),
  ('00000000-0000-0000-0000-000002632052', 'Sec', 'X', '00000000-0000-0000-0000-000002632152'),
  ('00000000-0000-0000-0000-000002632053', 'Admin', 'X', '00000000-0000-0000-0000-000002632153'),
  ('00000000-0000-0000-0000-000002632054', 'Pinned', 'Sec', '00000000-0000-0000-0000-000002632154'),
  ('00000000-0000-0000-0000-000002632055', 'Expired', 'Sec', '00000000-0000-0000-0000-000002632155'),
  ('00000000-0000-0000-0000-000002632056', 'Site', 'Admin', '00000000-0000-0000-0000-000002632156'),
  ('00000000-0000-0000-0000-000002632057', 'Trial', 'Sec', '00000000-0000-0000-0000-000002632157'),
  ('00000000-0000-0000-0000-000002632061', 'Exhib', 'One', null),
  ('00000000-0000-0000-0000-000002632062', 'Exhib', 'Two', null);

insert into public.user_roles (user_id, role_id, club_id, show_id, is_active, expires_at, auth_user_id)
select g.uid, r.id, g.club_id, g.show_id, true, g.expires_at, g.auth_id
from (values
  ('00000000-0000-0000-0000-000002632051'::uuid, 'club_admin', '00000000-0000-0000-0000-000002632001'::uuid,
   null::uuid, null::timestamptz, '00000000-0000-0000-0000-000002632151'::uuid),
  ('00000000-0000-0000-0000-000002632051', 'secretary', '00000000-0000-0000-0000-000002632002',
   null, null, '00000000-0000-0000-0000-000002632151'),
  ('00000000-0000-0000-0000-000002632052', 'secretary', '00000000-0000-0000-0000-000002632001',
   null, null, '00000000-0000-0000-0000-000002632152'),
  ('00000000-0000-0000-0000-000002632053', 'club_admin', '00000000-0000-0000-0000-000002632001',
   null, null, '00000000-0000-0000-0000-000002632153'),
  ('00000000-0000-0000-0000-000002632054', 'secretary', '00000000-0000-0000-0000-000002632001',
   '00000000-0000-0000-0000-000002632011', null, '00000000-0000-0000-0000-000002632154'),
  ('00000000-0000-0000-0000-000002632055', 'secretary', '00000000-0000-0000-0000-000002632001',
   null, now() - interval '1 day', '00000000-0000-0000-0000-000002632155'),
  ('00000000-0000-0000-0000-000002632056', 'site_admin', null,
   null, null, '00000000-0000-0000-0000-000002632156'),
  ('00000000-0000-0000-0000-000002632057', 'trial_secretary', '00000000-0000-0000-0000-000002632001',
   null, null, '00000000-0000-0000-0000-000002632157')
) as g(uid, role_name, club_id, show_id, expires_at, auth_id)
join public.roles r on r.name = g.role_name;

-- Forms: 071 exhibitor one at X1, 072 exhibitor two at X1, 073 exhibitor one at Y1,
-- 074 secX's own form as an exhibitor at Y1.
insert into public.enrollments (id, show_id, handler_id, payment_status) values
  ('00000000-0000-0000-0000-000002632071', '00000000-0000-0000-0000-000002632011',
   '00000000-0000-0000-0000-000002632061', 'pending'),
  ('00000000-0000-0000-0000-000002632072', '00000000-0000-0000-0000-000002632011',
   '00000000-0000-0000-0000-000002632062', 'pending'),
  ('00000000-0000-0000-0000-000002632073', '00000000-0000-0000-0000-000002632012',
   '00000000-0000-0000-0000-000002632061', 'pending'),
  ('00000000-0000-0000-0000-000002632074', '00000000-0000-0000-0000-000002632012',
   '00000000-0000-0000-0000-000002632052', 'pending');

-- One ledger row per show, written with the ledger's own triggers off (fixture only).
alter table public.show_payments disable trigger user;
insert into public.show_payments (show_id, enrollment_id, kind, amount, method, received_on) values
  ('00000000-0000-0000-0000-000002632011', '00000000-0000-0000-0000-000002632072', 'payment', 10, 'cash', current_date),
  ('00000000-0000-0000-0000-000002632012', '00000000-0000-0000-0000-000002632073', 'payment', 10, 'cash', current_date);
alter table public.show_payments enable trigger user;

create temp table results (label text, got text, want text) on commit drop;
grant all on results to public;

-- as(person): become that signed-in caller for the statements that follow.
create function pg_temp.act_as(p_auth uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub', p_auth::text, true),
         set_config('request.jwt.claims',
           json_build_object('sub', p_auth, 'role', 'authenticated')::text, true);
$$;

-- try(sql): run one statement as the current caller; 'ok' when it touched at least one row,
-- 'no rows' when it touched none (RLS hid the row), else SQLSTATE/HINT.
create function pg_temp.try(p_sql text) returns text language plpgsql as $$
declare
  v_hint text;
  v_rows bigint;
begin
  execute p_sql;
  get diagnostics v_rows = row_count;
  return case when v_rows > 0 then 'ok' else 'no rows' end;
exception when others then
  get stacked diagnostics v_hint = pg_exception_hint;
  return sqlstate || coalesce('/' || nullif(v_hint, ''), '');
end
$$;

-- Each person's four answers on each show, as that caller.
create function pg_temp.answers(p_who text, p_auth uuid) returns void language plpgsql as $$
declare
  s record;
begin
  perform pg_temp.act_as(p_auth);
  for s in select * from (values ('X1', '00000000-0000-0000-0000-000002632011'::uuid),
                                 ('Y1', '00000000-0000-0000-0000-000002632012'::uuid)) v(name, id) loop
    insert into results values
      (p_who || ' manage ' || s.name, public.can_manage_show(s.id)::text, null),
      (p_who || ' office ' || s.name, public.is_show_office_manager(s.id)::text,
       public.can_manage_show(s.id)::text),
      (p_who || ' operate ' || s.name, public.is_show_operator(s.id)::text, null);
  end loop;
end
$$;

grant execute on all functions in schema pg_temp to public;

SET LOCAL ROLE authenticated;

select pg_temp.answers('mixed',   '00000000-0000-0000-0000-000002632151');
select pg_temp.answers('secX',    '00000000-0000-0000-0000-000002632152');
select pg_temp.answers('adminX',  '00000000-0000-0000-0000-000002632153');
select pg_temp.answers('pinned',  '00000000-0000-0000-0000-000002632154');
select pg_temp.answers('expired', '00000000-0000-0000-0000-000002632155');
select pg_temp.answers('site',    '00000000-0000-0000-0000-000002632156');
select pg_temp.answers('trialX',  '00000000-0000-0000-0000-000002632157');

-- 1. mixed on X1: refused every money write, in plain codes.
select pg_temp.act_as('00000000-0000-0000-0000-000002632151');
insert into results values
  ('mixed record payment X1', pg_temp.try($q$select public.record_enrollment_payment(
     '00000000-0000-0000-0000-000002632071', 'payment', 10, 'cash', current_date - 1, null, null, null)$q$), '42501'),
  ('mixed paid online X1', pg_temp.try($q$select public.mark_enrollment_paid_online(
     '00000000-0000-0000-0000-000002632071')$q$), '42501'),
  ('mixed status X1', pg_temp.try($q$update public.enrollments set payment_status = 'waived'
     where id = '00000000-0000-0000-0000-000002632071'$q$), '42501/payment_status_not_allowed'),
  -- a non-status edit of the same form is still the row policy's business, and passes
  ('mixed notes X1', pg_temp.try($q$update public.enrollments set notes = 'desk note'
     where id = '00000000-0000-0000-0000-000002632071'$q$), 'ok'),
  -- on her own club's show she operates
  ('mixed status Y1', pg_temp.try($q$update public.enrollments set payment_status = 'waived'
     where id = '00000000-0000-0000-0000-000002632073'$q$), 'ok'),
  -- 2. carrying an X1 form to Y1 needs the right on X1 too, status change or not
  ('mixed move X1->Y1 with status', pg_temp.try($q$update public.enrollments
     set show_id = '00000000-0000-0000-0000-000002632012', payment_status = 'waived'
     where id = '00000000-0000-0000-0000-000002632072'$q$), '42501/enrollment_show_move_not_allowed'),
  ('mixed move X1->Y1 alone', pg_temp.try($q$update public.enrollments
     set show_id = '00000000-0000-0000-0000-000002632012'
     where id = '00000000-0000-0000-0000-000002632072'$q$), '42501/enrollment_show_move_not_allowed'),
  -- 6. reads X1's ledger as staff on X1
  ('mixed reads X1 ledger', (select count(*) from public.show_payments
     where show_id = '00000000-0000-0000-0000-000002632011')::text, '1');

-- 3. secX keeps every right on X1.
select pg_temp.act_as('00000000-0000-0000-0000-000002632152');
insert into results values
  ('secX record payment X1', pg_temp.try($q$select public.record_enrollment_payment(
     '00000000-0000-0000-0000-000002632071', 'payment', 10, 'cash', current_date - 1, null, null, null)$q$), 'ok'),
  ('secX status X1', pg_temp.try($q$update public.enrollments set payment_status = 'waived'
     where id = '00000000-0000-0000-0000-000002632072'$q$), 'ok'),
  -- 5. her own form at another club's show
  ('secX own form status Y1', pg_temp.try($q$update public.enrollments set payment_status = 'waived'
     where id = '00000000-0000-0000-0000-000002632074'$q$), '42501/payment_status_not_allowed'),
  -- ... nor carry it to her own club's show
  ('secX own form move Y1->X1', pg_temp.try($q$update public.enrollments
     set show_id = '00000000-0000-0000-0000-000002632011'
     where id = '00000000-0000-0000-0000-000002632074'$q$), '42501/enrollment_show_move_not_allowed'),
  ('secX reads Y1 ledger', (select count(*) from public.show_payments
     where show_id = '00000000-0000-0000-0000-000002632012')::text, '0');

-- adminX: staff, not an operator (unchanged by this migration).
select pg_temp.act_as('00000000-0000-0000-0000-000002632153');
insert into results values
  ('adminX record payment X1', pg_temp.try($q$select public.record_enrollment_payment(
     '00000000-0000-0000-0000-000002632071', 'payment', 10, 'cash', current_date - 1, null, null, null)$q$), '42501'),
  -- the fixture row and the payment secX recorded above
  ('adminX reads X1 ledger', (select count(*) from public.show_payments
     where show_id = '00000000-0000-0000-0000-000002632011')::text, '2');

-- pinned and expired: no money rights.
select pg_temp.act_as('00000000-0000-0000-0000-000002632154');
insert into results values
  ('pinned record payment X1', pg_temp.try($q$select public.record_enrollment_payment(
     '00000000-0000-0000-0000-000002632071', 'payment', 10, 'cash', current_date - 1, null, null, null)$q$), '42501');
select pg_temp.act_as('00000000-0000-0000-0000-000002632155');
insert into results values
  ('expired record payment X1', pg_temp.try($q$select public.record_enrollment_payment(
     '00000000-0000-0000-0000-000002632071', 'payment', 10, 'cash', current_date - 1, null, null, null)$q$), '42501');

-- site admin keeps every right.
select pg_temp.act_as('00000000-0000-0000-0000-000002632156');
insert into results values
  ('site status X1', pg_temp.try($q$update public.enrollments set payment_status = 'pending'
     where id = '00000000-0000-0000-0000-000002632072'$q$), 'ok');

RESET ROLE;

-- Expected answers for the predicates (want left null above).
update results set want = v.want
from (values
  ('mixed manage X1', 'true'), ('mixed operate X1', 'false'),
  ('mixed manage Y1', 'true'), ('mixed operate Y1', 'true'),
  ('secX manage X1', 'true'), ('secX operate X1', 'true'),
  ('secX manage Y1', 'false'), ('secX operate Y1', 'false'),
  ('adminX manage X1', 'true'), ('adminX operate X1', 'false'),
  ('adminX manage Y1', 'false'), ('adminX operate Y1', 'false'),
  ('pinned manage X1', 'false'), ('pinned operate X1', 'false'),
  ('pinned manage Y1', 'false'), ('pinned operate Y1', 'false'),
  ('expired manage X1', 'false'), ('expired operate X1', 'false'),
  ('expired manage Y1', 'false'), ('expired operate Y1', 'false'),
  ('site manage X1', 'true'), ('site operate X1', 'true'),
  ('site manage Y1', 'true'), ('site operate Y1', 'true'),
  -- staff on X1 through is_trial_secretary, but not an operator
  ('trialX manage X1', 'true'), ('trialX operate X1', 'false'),
  ('trialX manage Y1', 'false'), ('trialX operate Y1', 'false')
) as v(label, want)
where results.label = v.label;

do $$
declare
  r record;
  n int;
  v_src text;
begin
  select count(*) into n from results where want is null;
  if n > 0 then
    raise exception 'MYK9-2632 FAIL: % results have no expected answer', n;
  end if;
  for r in select * from results where got is distinct from want loop
    raise exception 'MYK9-2632 FAIL %: got %, want %', r.label, r.got, r.want;
  end loop;
  if (select show_id from public.enrollments where id = '00000000-0000-0000-0000-000002632072')
     <> '00000000-0000-0000-0000-000002632011' then
    raise exception 'MYK9-2632 FAIL: the refused move left the form on another show';
  end if;
  if (select show_id from public.enrollments where id = '00000000-0000-0000-0000-000002632074')
     <> '00000000-0000-0000-0000-000002632012' then
    raise exception 'MYK9-2632 FAIL: secX''s refused move left her form on another show';
  end if;
  -- The allowed writes landed: secX waived 072, then the site admin set it back to pending;
  -- mixed waived 073 on her own club's show and wrote 071's note.
  if (select payment_status from public.enrollments where id = '00000000-0000-0000-0000-000002632072')
     <> 'pending' then
    raise exception 'MYK9-2632 FAIL: 072 is not pending after the site admin''s change';
  end if;
  if (select payment_status from public.enrollments where id = '00000000-0000-0000-0000-000002632073')
     <> 'waived' then
    raise exception 'MYK9-2632 FAIL: mixed''s status change on Y1 did not land';
  end if;
  -- (secX's recorded payment may settle 071; mixed's refused 'waived' must not be on it)
  if (select payment_status from public.enrollments where id = '00000000-0000-0000-0000-000002632071')
     = 'waived'
     or (select notes from public.enrollments where id = '00000000-0000-0000-0000-000002632071')
        is distinct from 'desk note' then
    raise exception 'MYK9-2632 FAIL: 071 took the refused waive, or lost the desk note';
  end if;
  -- 7. the money guard reads the operator rule
  v_src := pg_get_functiondef('public.restrict_enrollment_money_columns()'::regprocedure);
  if v_src not like '%is_show_operator(new.show_id)%'
     or v_src not like '%is_show_operator(old.show_id)%'
     or v_src like '%has_role(%' then
    raise exception 'MYK9-2632 FAIL: restrict_enrollment_money_columns does not use is_show_operator';
  end if;
  raise notice 'PASS MYK9-2632 (% checks)', (select count(*) from results);
end
$$;

rollback;
