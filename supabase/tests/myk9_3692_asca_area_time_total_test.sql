-- MYK9-3692: the areas of an ASCA Advanced or Excellent Interior share one max time.
--
-- For each level, as the assigned judge: two areas may add up to exactly the total,
-- one second more is refused (both areas given, or one area's time reused by the
-- other), and switching to two areas after a long single-area time clears the times
-- instead of refusing.
--
-- Fixtures roll back.

begin;

-- Fixtures: one Advanced and one Excellent Interior, one judge
insert into public.people (id, first_name, last_name, auth_user_id) values
  ('00000000-0000-0000-0000-000003692011', 'Jay', 'Judge', '00000000-0000-0000-0000-000003692101');
insert into public.clubs (id, name) values
  ('00000000-0000-0000-0000-000003692020', 'MYK9-3692 Club');
insert into public.shows (id, name, organization, start_date, end_date, club_id, status) values
  ('00000000-0000-0000-0000-000003692021', 'MYK9-3692 Show', 'ASCA', current_date, current_date,
   '00000000-0000-0000-0000-000003692020', 'published');
insert into public.trials (id, show_id, name, date, registry_id) values
  ('00000000-0000-0000-0000-000003692022', '00000000-0000-0000-0000-000003692021',
   'MYK9-3692 Trial', current_date, 'ASCA');
insert into public.classes (id, trial_id, name, status, element, level, section, num_areas) values
  ('00000000-0000-0000-0000-000003692023', '00000000-0000-0000-0000-000003692022',
   'Interior Excellent', 'upcoming', 'Interior', 'Excellent', 'A', 1),
  ('00000000-0000-0000-0000-000003692024', '00000000-0000-0000-0000-000003692022',
   'Interior Advanced', 'upcoming', 'Interior', 'Advanced', 'A', 1);
insert into public.judge_assignments (person_id, show_id, trial_id, class_id, status, confirmed_at)
select '00000000-0000-0000-0000-000003692011', '00000000-0000-0000-0000-000003692021',
       '00000000-0000-0000-0000-000003692022', c.id, 'confirmed', now()
  from public.classes c
 where c.trial_id = '00000000-0000-0000-0000-000003692022';

create or replace function pg_temp.as_account(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub', p_uid::text, true),
         set_config('request.jwt.claims',
           jsonb_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp.as_account(uuid) to authenticated;

set local role authenticated;
select pg_temp.as_account('00000000-0000-0000-0000-000003692101');

do $$
declare
  c record;
  v_row record;
begin
  for c in select * from (values
      ('Advanced', '00000000-0000-0000-0000-000003692024'::uuid, 300),
      ('Excellent', '00000000-0000-0000-0000-000003692023'::uuid, 360)
    ) as t(level, id, total)
  loop
    -- One area may take the whole total.
    perform public.ringside_update_class(c.id,
              jsonb_build_object('time_limit_seconds', c.total), null);

    -- Switching to two areas would double it: accepted, and the times clear.
    perform public.ringside_update_class(c.id, jsonb_build_object('num_areas', 2), null);
    select num_areas, time_limit_seconds, time_limit_area2_seconds into v_row
      from public.classes where id = c.id;
    if v_row.num_areas is distinct from 2 or v_row.time_limit_seconds is not null
       or v_row.time_limit_area2_seconds is not null then
      raise exception 'FAIL % switch to 2 areas left %', c.level, to_jsonb(v_row);
    end if;

    perform public.ringside_update_class(c.id, jsonb_build_object(
              'time_limit_seconds', c.total / 2, 'time_limit_area2_seconds', c.total / 2), null);

    begin
      perform public.ringside_update_class(c.id, jsonb_build_object(
                'time_limit_seconds', c.total / 2, 'time_limit_area2_seconds', c.total / 2 + 1), null);
      raise exception 'FAIL % accepted a pair one second over', c.level;
    exception when invalid_parameter_value then null;
    end;

    begin
      perform public.ringside_update_class(c.id,
                jsonb_build_object('time_limit_area2_seconds', c.total / 2 + 1), null);
      raise exception 'FAIL % accepted area 2 alone taking the pair over', c.level;
    exception when invalid_parameter_value then null;
    end;

    -- Area 2 cleared runs area 1's time, so area 1 may not pass half.
    begin
      perform public.ringside_update_class(c.id, jsonb_build_object(
                'time_limit_seconds', c.total / 2 + 1, 'time_limit_area2_seconds', null), null);
      raise exception 'FAIL % accepted a reused area 1 time over the total', c.level;
    exception when invalid_parameter_value then null;
    end;

    -- A switch whose times still fit keeps them.
    perform public.ringside_update_class(c.id, jsonb_build_object('num_areas', 1), null);
    perform public.ringside_update_class(c.id, jsonb_build_object('num_areas', 2), null);
    if (select time_limit_area2_seconds from public.classes where id = c.id)
       is distinct from c.total / 2 then
      raise exception 'FAIL % lost a pair that fits', c.level;
    end if;

    raise notice 'PASS % areas share % s', c.level, c.total;
  end loop;
end $$;

reset role;

rollback;
