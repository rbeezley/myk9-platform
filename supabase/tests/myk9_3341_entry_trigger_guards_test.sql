-- MYK9-3341: the WHEN clauses on three entries triggers skip only what the
-- trigger functions would have ignored.
-- Behavioral test for 20261221215700_myk9_3341_cheaper_score_saves.sql.
--
--   A. each WHEN clause names exactly the columns its function compares
--   B. a held entry: every protected column is still refused, one at a time
--   C. a cancelled class: every protected column is still refused, one at a time
--   D. a refund decision is still written only through its RPC, per column
--   E. unrelated updates never call the three functions (with a positive control)
--   F. the inlined accounted rule counts exactly what private.entry_is_accounted does
--
-- Run with psql -X -v ON_ERROR_STOP=1 against a migrated local database; the
-- fixture rolls back.

begin;

alter table public.classes disable trigger trg_notify_class_status_push;
alter table public.classes disable trigger trg_notify_class_results_push;

insert into public.people (id, first_name, last_name, auth_user_id) values
  ('00000000-0000-0000-0000-000003341011', 'Mgr', 'Admin', '00000000-0000-0000-0000-000003341101');
insert into public.user_roles (user_id, role_id, is_active, auth_user_id)
select '00000000-0000-0000-0000-000003341011', r.id, true, '00000000-0000-0000-0000-000003341101'
  from public.roles r where r.name = 'site_admin';

insert into public.clubs (id, name) values ('00000000-0000-0000-0000-000003341001', 'MYK9-3341 Club');
insert into public.shows (id, name, organization, start_date, end_date, club_id, status)
values ('00000000-0000-0000-0000-000003341002', 'MYK9-3341 Show', 'AKC', current_date, current_date,
  '00000000-0000-0000-0000-000003341001', 'published');
insert into public.trials (id, show_id, name, date, registry_id, trial_type)
values ('00000000-0000-0000-0000-000003341003', '00000000-0000-0000-0000-000003341002',
  'MYK9-3341 Trial', current_date, 'AKC', 'Scent Work');
-- 021 held entries, 022 cancelled, 023 running, 024 accounted-rule parity.
insert into public.classes (id, trial_id, name, status, element, level, section)
select ('00000000-0000-0000-0000-0000033410' || n)::uuid, '00000000-0000-0000-0000-000003341003',
       'Class ' || n, 'in_progress', 'Container', 'Novice', s
  from (values ('21', 'A'), ('22', 'B'), ('23', 'C'), ('24', 'D')) as c(n, s);

insert into public.dogs (id, name, call_name, breed)
select ('00000000-0000-0000-0000-0000033411' || lpad(n::text, 2, '0'))::uuid, 'Dog ' || n, 'Dog ' || n, 'Beagle'
  from generate_series(1, 40) n;
-- Dog 1 has no registration number: its entry is held. Every other dog has one.
insert into public.dog_registrations (dog_id, organization, registration_number, is_primary)
select ('00000000-0000-0000-0000-0000033411' || lpad(n::text, 2, '0'))::uuid, 'AKC', 'SR3341' || n, true
  from generate_series(2, 40) n;

alter table public.entries disable trigger trg_entries_require_dog_registration;
-- 131 held and scored, 132 cancelled-class and scored, 133 running.
insert into public.entries (id, dog_id, class_id, show_id, trial_id, entry_status, armband, run_order,
  check_in_status, is_scored, result_status, search_time_seconds)
select ('00000000-0000-0000-0000-0000033411' || v.e)::uuid,
       ('00000000-0000-0000-0000-0000033411' || v.d)::uuid,
       ('00000000-0000-0000-0000-0000033410' || v.c)::uuid,
       '00000000-0000-0000-0000-000003341002', '00000000-0000-0000-0000-000003341003',
       'confirmed', v.d, 1, 'no-status', v.s, case when v.s then 'qualified' else 'pending' end,
       case when v.s then 30 else 0 end
  from (values ('31', '01', '21', true), ('32', '02', '22', true), ('33', '03', '23', false))
       as v(e, d, c, s);
update public.classes set status = 'cancelled', status_source = 'manual'
 where id = '00000000-0000-0000-0000-000003341022';

-- A. The WHEN lists and the functions' own lists are the same set.
do $$
declare
  r record;
  v_old text[];
  v_new text[];
  v_want text[];
begin
  for r in
    select t.tgname, pg_get_triggerdef(t.oid) as def, p.prosrc,
           case t.tgname when 'trg_02_entries_refuse_cancelled_class_writes'
                then array['check_in_status', 'is_in_ring'] else '{}'::text[] end as extra
      from pg_trigger t join pg_proc p on p.oid = t.tgfoid
     where t.tgrelid = 'public.entries'::regclass
       and t.tgname in ('trg_entries_block_score_when_awaiting_registration',
                        'trg_02_entries_refuse_cancelled_class_writes')
  loop
    select array_agg(distinct m[1] order by m[1]) into v_old from regexp_matches(r.def, 'old\.([a-z0-9_]+)', 'g') m;
    select array_agg(distinct m[1] order by m[1]) into v_new from regexp_matches(r.def, 'new\.([a-z0-9_]+)', 'g') m;
    select array_agg(distinct c order by c) into v_want
      from (select (regexp_matches(substring(r.prosrc from 'v_score_cols constant text\[\] := ARRAY\[([^\]]*)\]'),
                                   '''([a-z0-9_]+)''', 'g'))[1] as c
            union all select unnest(r.extra)) x;
    if v_want is null or v_old is distinct from v_want or v_new is distinct from v_want then
      raise exception 'FAIL A % WHEN columns differ from the function: old % new % want %',
        r.tgname, v_old, v_new, v_want;
    end if;
    if r.tgname = 'trg_entries_block_score_when_awaiting_registration' and cardinality(v_want) < 30 then
      raise exception 'FAIL A parser control: only % score columns read', cardinality(v_want);
    end if;
  end loop;
  select array_agg(distinct m[1] order by m[1]) into v_new
    from pg_trigger t, regexp_matches(pg_get_triggerdef(t.oid), 'new\.([a-z0-9_]+)', 'g') m
   where t.tgname = 'trg_restrict_entry_refund_decision_columns';
  if v_new is distinct from array['entry_status', 'refund_decided_at', 'refund_decided_by',
                                  'refund_decision', 'refund_decision_reason'] then
    raise exception 'FAIL A refund decision WHEN columns: %', v_new;
  end if;
  raise notice 'PASS A each WHEN clause names the columns its function compares';
end $$;

-- B and C. Every protected column, changed on its own, is refused.
do $$
declare
  v_target record;
  v_col text;
  v_type text;
  v_expr text;
  v_hint text;
  v_count integer;
begin
  for v_target in
    select * from (values
      ('00000000-0000-0000-0000-000003341131'::uuid, 'registration_number_needed',
       'trg_entries_block_score_when_awaiting_registration'),
      ('00000000-0000-0000-0000-000003341132'::uuid, 'class_cancelled',
       'trg_02_entries_refuse_cancelled_class_writes')) as v(entry, hint, trg)
  loop
    v_count := 0;
    for v_col in
      select distinct m[1] from pg_trigger t,
             regexp_matches(pg_get_triggerdef(t.oid), 'new\.([a-z0-9_]+)', 'g') m
       where t.tgname = v_target.trg order by 1
    loop
      select format_type(a.atttypid, null) into v_type from pg_attribute a
       where a.attrelid = 'public.entries'::regclass and a.attname = v_col;
      v_expr := case
        when v_col = 'result_status' then '''nq'''
        when v_col = 'check_in_status' then '''checked-in'''
        when v_col = 'is_scored' then 'not coalesce(is_scored, false)'
        when v_type = 'boolean' then format('not coalesce(%I, false)', v_col)
        when v_type like 'timestamp%' then 'now()'
        when v_type = 'text' then '''changed'''
        else format('coalesce(%I, 0) + 1', v_col)
      end;
      begin
        execute format('update public.entries set %I = %s where id = %L', v_col, v_expr, v_target.entry);
        raise exception 'FAIL % accepted a change to %', v_target.hint, v_col;
      exception when check_violation then
        get stacked diagnostics v_hint = pg_exception_hint;
        if v_hint is distinct from v_target.hint then
          raise exception 'FAIL % change to % refused by something else: % (%)',
            v_target.hint, v_col, sqlerrm, v_hint;
        end if;
      end;
      v_count := v_count + 1;
    end loop;
    if v_count < 32 then
      raise exception 'FAIL % only % columns tried', v_target.hint, v_count;
    end if;
    raise notice 'PASS % refused on each of % columns', v_target.hint, v_count;
  end loop;
end $$;

-- D. Refund decision columns, per column, as a signed-in caller.
do $$
declare
  v_col text;
  v_expr text;
  v_message text;
begin
  -- The column grants are what normally stop this; grant them inside this
  -- rolled-back test so that the trigger is what is measured.
  grant update (refund_decision, refund_decided_at, refund_decided_by, refund_decision_reason)
    on public.entries to authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000003341101', true),
          set_config('request.jwt.claims',
            '{"sub":"00000000-0000-0000-0000-000003341101","role":"authenticated"}', true);
  for v_col, v_expr in
    select * from (values
      ('refund_decision', '''denied'''),
      ('refund_decided_at', 'now()'),
      ('refund_decided_by', '''00000000-0000-0000-0000-000003341011'''),
      ('refund_decision_reason', '''because''')) as v(c, e)
  loop
    begin
      set local role authenticated;
      execute format('update public.entries set %I = %s where id = %L', v_col, v_expr,
        '00000000-0000-0000-0000-000003341133');
      raise exception 'FAIL D % was written directly', v_col;
    exception when insufficient_privilege then
      get stacked diagnostics v_message = message_text;
      if v_message <> 'refund decisions are written only through set_entry_refund_decision' then
        raise exception 'FAIL D % refused by something else: %', v_col, v_message;
      end if;
    end;
  end loop;
  reset role;
  perform set_config('request.jwt.claims', '', true),
          set_config('request.jwt.claim.sub', '', true);
  raise notice 'PASS D refund decision columns are still refused';
end $$;

-- E. Unrelated updates never call the three functions.
do $$
declare
  v_calls bigint;
  v_refund bigint;
begin
  set local track_functions = 'all';
  update public.entries set run_order = 9, final_placement = null, check_in_status = 'no-status'
   where id = '00000000-0000-0000-0000-000003341131';
  update public.entries set run_order = 9 where id = '00000000-0000-0000-0000-000003341132';
  -- B to D ran before tracking was on, so any count here is from these updates.
  select coalesce(sum(pg_stat_get_xact_function_calls(p.oid)), 0) into v_calls from pg_proc p
   where p.proname in ('entries_block_score_when_awaiting_registration',
                       'entries_refuse_cancelled_class_writes',
                       'restrict_entry_refund_decision_columns');
  if v_calls <> 0 then
    raise exception 'FAIL E unrelated updates called a guard % times', v_calls;
  end if;
  update public.entries set total_faults = 1 where id = '00000000-0000-0000-0000-000003341133';
  select coalesce(sum(pg_stat_get_xact_function_calls(p.oid)), 0) into v_calls from pg_proc p
   where p.proname in ('entries_block_score_when_awaiting_registration',
                       'entries_refuse_cancelled_class_writes');
  select coalesce(sum(pg_stat_get_xact_function_calls(p.oid)), 0) into v_refund from pg_proc p
   where p.proname = 'restrict_entry_refund_decision_columns';
  if v_calls <> 2 or v_refund <> 0 then
    raise exception 'FAIL E control: a score update should call the two score guards only, counted % and %',
      v_calls, v_refund;
  end if;
  update public.entries set entry_status = 'withdrawn' where id = '00000000-0000-0000-0000-000003341133';
  select coalesce(sum(pg_stat_get_xact_function_calls(p.oid)), 0) into v_refund from pg_proc p
   where p.proname = 'restrict_entry_refund_decision_columns';
  if v_refund <> 1 then
    raise exception 'FAIL E control: a status change should call the refund guard once, counted %', v_refund;
  end if;
  raise notice 'PASS E unrelated updates skip all three guards; each runs for its own columns';
end $$;

-- F. The inlined accounted rule against the helper, over every combination.
do $$
declare
  v_want integer;
  v_got integer;
  v_status text;
begin
  insert into public.entries (dog_id, class_id, show_id, trial_id, entry_status, armband, run_order,
    check_in_status, is_scored, result_status)
  select ('00000000-0000-0000-0000-0000033411' || lpad((3 + row_number() over ())::text, 2, '0'))::uuid,
         '00000000-0000-0000-0000-000003341024', '00000000-0000-0000-0000-000003341002',
         '00000000-0000-0000-0000-000003341003', 'confirmed', (3 + row_number() over ())::text,
         row_number() over (), 'no-status', s.scored, r.result
    from (values (true), (false)) s(scored),
         (values ('pending'), ('qualified'), ('nq'), ('absent'), ('excused'), ('disqualified'),
                 ('withdrawn')) r(result);

  select count(*) filter (where private.entry_is_accounted(is_scored, result_status)) into v_want
    from public.entries where class_id = '00000000-0000-0000-0000-000003341024';
  select finished into v_got
    from private.class_progress_for_classes(array['00000000-0000-0000-0000-000003341024'::uuid]);
  if v_want <> 11 or v_got is distinct from v_want then
    raise exception 'FAIL F class_progress finished % vs helper %', v_got, v_want;
  end if;

  -- refresh_class_scoring_state: not complete while a dog is owed a run,
  -- complete once every dog is accounted for.
  select status into v_status from public.classes where id = '00000000-0000-0000-0000-000003341024';
  if v_status is distinct from 'in_progress' then
    raise exception 'FAIL F setup status %', v_status;
  end if;
  update public.entries set result_status = 'excused'
   where class_id = '00000000-0000-0000-0000-000003341024'
     and not private.entry_is_accounted(is_scored, result_status);
  select status, scored_count into v_status, v_got
    from public.classes where id = '00000000-0000-0000-0000-000003341024';
  if v_status is distinct from 'completed' or v_got is distinct from 7 then
    raise exception 'FAIL F rollup after settling every dog: % / %', v_status, v_got;
  end if;
  raise notice 'PASS F inlined accounted rule matches private.entry_is_accounted';
end $$;

rollback;
