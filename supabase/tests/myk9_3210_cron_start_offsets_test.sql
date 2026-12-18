-- MYK9-3210: the jobs moved off the shared marks keep their frequency, the two jobs scheduled by
-- migration alone exist, and no start minute is shared by more than three frequent jobs.
--
-- "Frequent" = a minute field of the form */N or A-B/N with N >= 5 (every-minute jobs such as the
-- ringside safety sampler are not counted: they start every minute by design).
begin;

do $$
declare
  v_expected constant text[] := array[
    'access-request-emails=2-57/5 * * * *',
    'sample-app-presence=3-58/5 * * * *',
    'class-results-push-retry=4-59/5 * * * *',
    'club-follow-alerts=8-58/10 * * * *',
    'waitlist-offer-expiration=12-57/15 * * * *'
  ];
  -- Scheduled by migration with no Vault dependency, so present in every database.
  v_required constant text[] := array['sample-app-presence', 'waitlist-offer-expiration'];
  v_item text;
  v_name text;
  v_schedule text;
  v_worst record;
begin
  foreach v_name in array v_required loop
    if not exists (select 1 from cron.job where jobname = v_name) then
      raise exception 'FAIL % is not scheduled', v_name;
    end if;
  end loop;

  foreach v_item in array v_expected loop
    v_name := split_part(v_item, '=', 1);
    select schedule into v_schedule from cron.job where jobname = v_name;
    if v_schedule is null then
      raise notice 'SKIP % is not scheduled here (its Vault secret was absent at migration time)', v_name;
    elsif v_schedule <> split_part(v_item, '=', 2) then
      raise exception 'FAIL % has schedule %, expected %', v_name, v_schedule, split_part(v_item, '=', 2);
    end if;
  end loop;

  -- Expand each job's minute field (a comma list of N, A-B, */S or A-B/S parts) into the minutes
  -- it starts in, for every job that starts at most 12 times an hour. Every-minute jobs and the
  -- hourly/daily jobs (a single fixed minute) are left out: the former start every minute by
  -- design, the latter are not part of the 5/10/15-minute pile-up.
  with parts as (
    select j.jobname, trim(p) as part
      from cron.job j, unnest(string_to_array(split_part(j.schedule, ' ', 1), ',')) as p
     where split_part(j.schedule, ' ', 2) = '*'
  ), parsed as (
    select jobname,
           case when part like '*/%' then 0
                when part ~ '^[0-9]+' then (regexp_match(part, '^([0-9]+)'))[1]::int end as first_minute,
           case when part like '*/%' then 59
                when part ~ '^[0-9]+-[0-9]+' then (regexp_match(part, '^[0-9]+-([0-9]+)'))[1]::int
                when part ~ '^[0-9]+$' then (regexp_match(part, '^([0-9]+)'))[1]::int end as last_minute,
           coalesce((regexp_match(part, '/([0-9]+)$'))[1]::int, 1) as step,
           part
      from parts
  ), starts as (
    select jobname, m as minute
      from parsed, generate_series(first_minute, last_minute, step) m
     where part <> '*'
  ), frequent as (
    select jobname from starts group by jobname having count(*) between 2 and 12
  ), counted as (
    select s.minute, s.jobname from starts s join frequent f using (jobname)
  )
  select minute, count(*) as jobs, string_agg(jobname, ', ' order by jobname) as names
    into v_worst
    from counted
   group by minute
   order by count(*) desc, minute
   limit 1;

  if v_worst.jobs > 3 then
    raise exception 'FAIL minute % starts % frequent jobs: %', v_worst.minute, v_worst.jobs, v_worst.names;
  end if;
  raise notice 'PASS cron start offsets (busiest minute % has % job(s))', v_worst.minute, v_worst.jobs;
end $$;

rollback;
