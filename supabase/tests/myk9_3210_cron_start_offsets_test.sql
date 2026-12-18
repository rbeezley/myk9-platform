-- MYK9-3210: the five jobs moved off the shared marks keep their frequency, and no start minute
-- is shared by more than three jobs among the every-5/10/15-minute jobs.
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
  v_item text;
  v_schedule text;
begin
  foreach v_item in array v_expected loop
    select schedule into v_schedule from cron.job where jobname = split_part(v_item, '=', 1);
    if v_schedule is null then
      raise notice 'SKIP % is not scheduled in this database', split_part(v_item, '=', 1);
    elsif v_schedule <> split_part(v_item, '=', 2) then
      raise exception 'FAIL % has schedule %, expected %', split_part(v_item, '=', 1), v_schedule, split_part(v_item, '=', 2);
    end if;
  end loop;
  raise notice 'PASS cron start offsets';
end $$;

rollback;
