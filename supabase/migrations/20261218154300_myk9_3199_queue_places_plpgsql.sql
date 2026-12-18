-- MYK9-3199: get_my_entry_queue_places() cost ~12-20 ms per call on prod for an exhibitor with
-- 12-27 entries (measured idle, rolled back, as authenticated). Two causes, both per-call CPU
-- that a saturated database multiplies:
--
--   1. private.run_order_line_state() is a SQL function with CTEs and a SET clause, so it is
--      never inlined: the executor starts a fresh SPI query for EVERY entry row (about 150 us
--      each; 6 ms of a 40-row place count). It is rewritten as PL/pgSQL with the same logic
--      inline (simple expressions, no SPI). Checked equal on all 44,352 combinations of
--      lifecycle / check-in / result / scored / in-ring / held values.
--   2. entry_queue_places_for_classes() called the SQL SECURITY DEFINER lookup
--      entry_awaiting_registration_number() per waiting row (~0.3 ms each). The same predicate
--      now runs as an inline subquery (the function stays for its other callers).
--
-- The three queue-place functions also become PL/pgSQL so their plans are cached per
-- connection (the MYK9-3038 fix for get_account_today_entries). Bodies, signatures, return
-- types, security and grants are unchanged.
--
-- `#variable_conflict use_column`: RETURNS TABLE columns become PL/pgSQL variables that share
-- names with the columns the bodies read (entry_id, place, claim_state, class_id, ...).

begin;

create or replace function private.run_order_line_state(
  p_entry_status text,
  p_check_in_status text,
  p_result_status text,
  p_is_scored boolean,
  p_is_in_ring boolean,
  p_held boolean
)
returns text
language plpgsql
immutable
parallel safe
set search_path = ''
as $func$
declare
  v_lifecycle text := lower(btrim(coalesce(p_entry_status, '')));
  v_check_in text := lower(btrim(coalesce(p_check_in_status, 'no-status')));
  v_result text := lower(btrim(coalesce(p_result_status, '')));
  v_status text;
begin
  v_status := case
    -- settled elsewhere or declined: not a dog of this class
    when v_lifecycle in ('moved', 'not_accepted', 'rejected') then null
    -- not running, by precedence (R1-a): withdrawn, absent, pulled
    when v_lifecycle in ('withdrawn', 'cancelled') then null
    when v_lifecycle = 'absent' or v_result = 'absent' then null
    when v_lifecycle = 'scratched' or v_check_in = 'pulled' then null
    -- Pending (PENDING_ENTRY_STATUSES): listed, no place in line
    when v_lifecycle in ('submitted', 'pending', 'draft', 'no-status',
                         'pending-payment', 'paid', 'promotion-expired',
                         'waitlisted') then null
    -- accounted (private.entry_is_accounted): scored, or an absent/excused/disqualified/
    -- withdrawn result (a withdrawn result settles the dog like absent, MYK9-2770)
    when coalesce(p_is_scored, false)
         or v_result in ('absent', 'excused', 'disqualified', 'withdrawn') then null
    -- held for a registration number (MYK9-1162)
    when coalesce(p_held, false) then null
    -- the queue status: the check-in, else the lifecycle word ('' = none yet)
    else coalesce(nullif(v_check_in, ''),
                  case when v_lifecycle in ('accepted', '') then '' else v_lifecycle end)
  end;
  return case
    when v_status is null then null
    -- WAITING_STATUSES, the allowlist; '' (no status yet) is in line
    when v_status <> '' and v_status not in (
      'no-status', 'checked-in', 'at-gate', 'come-to-gate', 'conflict', 'in-ring',
      'draft', 'submitted', 'paid', 'confirmed', 'scheduled', 'pending-payment',
      'promotion-expired', 'move-up-requested', 'competing'
    ) then null
    when coalesce(p_is_in_ring, false) or v_status in ('in-ring', 'competing') then 'in_ring'
    else 'waiting'
  end;
end;
$func$;

-- ACL restated, unchanged: internal only.
revoke all on function private.run_order_line_state(text, text, text, boolean, boolean, boolean)
  from public, anon, authenticated;

create or replace function public.entry_queue_places_for_classes(p_class_ids uuid[])
returns table (entry_id uuid, place integer, claim_state text)
language plpgsql
stable
security definer
set search_path = ''
as $func$
#variable_conflict use_column
begin
  return query
  select w.id as entry_id,
         w.place,
         case
           when cs.on_paper then 'paper'
           -- a break or briefing is routine: the place is not moving, the class has not gone quiet
           when cs.status = 'in_progress'
                and cs.ring_phase is distinct from 'break'
                and cs.ring_phase is distinct from 'briefing'
                and cs.last_activity < now() - private.ring_claim_stale_after() then 'stale'
           else 'live'
         end as claim_state
    from (
      select e.id,
             e.class_id,
             e.run_order,
             row_number() over (
               partition by e.class_id
               -- the shared run order (runOrder.ts compareRunOrder)
               order by coalesce(nullif(e.run_order, 0), a.armband_key) nulls last,
                        a.armband_key nulls last,
                        coalesce(btrim(e.armband), '') collate "und-x-icu",
                        e.id
             )::integer as place
        from public.entries e
        cross join lateral (
          select private.run_order_armband_key(e.armband) as armband_key
        ) a
       where e.class_id = any (p_class_ids)
         and e.deleted_at is null
         -- waiting to run: in line and not in the ring (the in-ring dog is not in
         -- the waiting queue, runQueue INTENT). Judged without the held verdict
         -- first; the registration lookup runs only for a dog that would wait
         -- (MYK9-2780). A CASE, not an AND, so the planner cannot reorder it.
         and case
               when private.run_order_line_state(
                      e.entry_status, e.check_in_status, e.result_status, e.is_scored, e.is_in_ring,
                      false
                    ) = 'waiting'
               then not coalesce(
                      -- public.entry_awaiting_registration_number, inline: the lookup is a SQL
                      -- SECURITY DEFINER function, planned and run afresh for every row
                      e.dog_id is not null
                      and exists (
                        select 1
                          from public.classes hc
                          join public.trials ht on ht.id = hc.trial_id
                         where hc.id = e.class_id
                           and not (
                             lower(coalesce(ht.trial_type, '')) like '%conformation%'
                             and lower(concat_ws(' ', hc.name, hc.element, hc.level)) like '%puppy%'
                           )
                           and not exists (
                             select 1
                               from public.dog_registrations r
                              where r.dog_id = e.dog_id
                                and btrim(coalesce(r.registration_number, '')) <> ''
                                and public.normalize_registry_organization(r.organization)
                                    = public.normalize_registry_organization(
                                        coalesce(nullif(btrim(ht.registry_id), ''), 'AKC'))
                           )
                      ),
                      false
                    )
               else false
             end
    ) w
    join lateral (
      select c.status,
             c.ring_phase,
             coalesce(c.scores_on_paper, not s.uses_device_scoring, false) as on_paper,
             -- The quiet clock starts at the later of the last score / in-ring mark / phase
             -- change and the class's actual start. Never classes.updated_at: check-in and
             -- counter rollups bump it. NULL (neither exists) = not demonstrably quiet = live.
             greatest(ra.last_activity_at, c.actual_start_time) as last_activity
        from public.classes c
        left join public.trials t on t.id = c.trial_id
        left join public.shows s on s.id = t.show_id
        left join private.class_ring_activity ra on ra.class_id = c.id
       where c.id = w.class_id
    ) cs on true
   -- a dog with no run order set has no place yet, though it holds a slot in the count
   where coalesce(w.run_order, 0) <> 0;
end;
$func$;

-- ACL restated, unchanged: internal only.
revoke all on function public.entry_queue_places_for_classes(uuid[]) from public;
revoke all on function public.entry_queue_places_for_classes(uuid[]) from anon;
revoke all on function public.entry_queue_places_for_classes(uuid[]) from authenticated;

create or replace function private.class_progress_for_classes(p_class_ids uuid[])
returns table (class_id uuid, finished integer, total integer, claim_state text)
language plpgsql
stable
security definer
set search_path = ''
as $func$
#variable_conflict use_column
begin
  return query
  select c.id as class_id,
         coalesce(n.finished, 0)::integer as finished,
         coalesce(n.total, 0)::integer as total,
         -- the claim rule of entry_queue_places_for_classes, judged for the class
         case
           when coalesce(c.scores_on_paper, not s.uses_device_scoring, false) then 'paper'
           when c.status = 'in_progress'
                and c.ring_phase is distinct from 'break'
                and c.ring_phase is distinct from 'briefing'
                and greatest(ra.last_activity_at, c.actual_start_time)
                    < now() - private.ring_claim_stale_after() then 'stale'
           else 'live'
         end as claim_state
    from public.classes c
    left join public.trials t on t.id = c.trial_id
    left join public.shows s on s.id = t.show_id
    left join private.class_ring_activity ra on ra.class_id = c.id
    left join lateral (
      select count(*) as total,
             count(*) filter (where private.entry_is_accounted(e.is_scored, e.result_status)) as finished
        from public.entries e
       where e.class_id = c.id
         and e.deleted_at is null
         and coalesce(e.entry_status, '') not in
             ('scratched', 'withdrawn', 'moved', 'not_accepted', 'absent')
         and e.check_in_status is distinct from 'pulled'
    ) n on true
   where c.id = any (p_class_ids)
     and c.deleted_at is null;
end;
$func$;

revoke all on function private.class_progress_for_classes(uuid[]) from public, anon, authenticated;

create or replace function public.get_my_entry_queue_places(p_entry_ids uuid[])
returns table (
  entry_id uuid,
  place integer,
  claim_state text,
  class_finished integer,
  class_total integer,
  class_claim_state text
)
language plpgsql
stable
security definer
set search_path = ''
as $func$
#variable_conflict use_column
begin
  return query
  with me as (
    select p.id as person_id
      from public.people p
     where p.auth_user_id = (select auth.uid())
  ),
  -- The caller's own entries among the request, capped so one call cannot
  -- fan out over a whole show's classes.
  mine as (
    select e.id, e.class_id, e.run_order
      from public.entries e
     where e.id = any (p_entry_ids[1:200])
       and e.deleted_at is null
       and (
         exists (select 1 from me where me.person_id = e.handler_id)
         or exists (
           select 1
             from public.dogs d
             join me on me.person_id = d.owner_id
            where d.id = e.dog_id
         )
       )
  ),
  waiting as (
    select s.entry_id, s.place, s.claim_state
      from public.entry_queue_places_for_classes(
        array(select distinct m.class_id from mine m where m.class_id is not null)
      ) s
  ),
  progress as (
    select cp.class_id, cp.finished, cp.total, cp.claim_state
      from private.class_progress_for_classes(
        array(select distinct m.class_id from mine m where m.class_id is not null)
      ) cp
  )
  select m.id as entry_id,
         w.place as place,
         w.claim_state as claim_state,
         pr.finished as class_finished,
         pr.total as class_total,
         pr.claim_state as class_claim_state
    from mine m
    left join waiting w on w.entry_id = m.id
    left join progress pr on pr.class_id = m.class_id;
end;
$func$;

revoke all on function public.get_my_entry_queue_places(uuid[]) from public;
revoke all on function public.get_my_entry_queue_places(uuid[]) from anon;
revoke all on function public.get_my_entry_queue_places(uuid[]) from authenticated;
grant execute on function public.get_my_entry_queue_places(uuid[]) to authenticated;
grant execute on function public.get_my_entry_queue_places(uuid[]) to service_role;

commit;

notify pgrst, 'reload schema';
