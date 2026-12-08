-- =============================================================================
-- Show activity timeline (MYK9-1948): one read-only look-back over a show
-- =============================================================================
-- Reports gets one "Show activity" report. This function is its only read: it unions the
-- records that already exist for their own purpose and writes nothing.
--
--   entry_status_history   status changes (accepted, pulled, moved, withdrawn ...)
--   entry_score_audit      score changes (field names only; no values leave the audit)
--   classes                results released, judge signed off
--   result_submissions     results sent to a registry, and withdrawn again
--   show_payments          payments and refunds recorded at the desk or on a form
--   show_incidents         the incident log
--   email_log              emails sent for the show
--   shows                  closed, reopened (+ the reopen reason from show_close_notes)
--
-- Access: show managers only (can_manage_show), checked inside the function because it is
-- SECURITY DEFINER. Exhibitors, judges and anon get nothing: it names exhibitors and money.
-- Actor names: auth uids (classes, show_payments) resolve through people.auth_user_id;
-- people.id (status history, result_submissions) resolve directly. Never people.id = auth.uid().
-- Newest first, capped at p_limit rows (default 1000, max 10000) so a score-heavy show cannot
-- return an unbounded set. The default matches PostgREST's max_rows (1000), which would cut a
-- longer answer silently; the caller knows it was capped when it receives p_limit rows.
-- Times stay timestamptz; the app renders them in the show's time zone.
-- Online-only look-back: not replicated.
-- =============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.show_activity_timeline(p_show_id uuid, p_limit integer DEFAULT 1000)
RETURNS TABLE (
  occurred_at timestamptz,
  kind text,
  actor_name text,
  dog_name text,
  class_name text,
  entry_id uuid,
  class_id uuid,
  trial_id uuid,
  detail jsonb
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  v_limit integer := least(greatest(coalesce(p_limit, 1000), 1), 10000);
BEGIN
  IF p_show_id IS NULL OR NOT (SELECT public.can_manage_show(p_show_id)) THEN
    RAISE EXCEPTION 'not allowed to read this show''s activity' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT t.occurred_at, t.kind, t.actor_name, t.dog_name, t.class_name,
         t.entry_id, t.class_id, t.trial_id, t.detail
    FROM (
      -- Entry status changes.
      SELECT h.changed_at AS occurred_at, 'status_change'::text AS kind,
             nullif(btrim(concat_ws(' ', ap.first_name, ap.last_name)), '') AS actor_name,
             d.call_name AS dog_name, c.name AS class_name,
             e.id AS entry_id, c.id AS class_id, c.trial_id AS trial_id,
             jsonb_build_object('previous', h.previous_status, 'new', h.new_status,
                                'reason', h.reason) AS detail
        FROM public.entry_status_history h
        JOIN public.entries e ON e.id = h.entry_id AND e.show_id = p_show_id
        LEFT JOIN public.dogs d ON d.id = e.dog_id
        LEFT JOIN public.classes c ON c.id = e.class_id
        LEFT JOIN public.people ap ON ap.id = h.changed_by
       WHERE h.changed_at IS NOT NULL

      UNION ALL
      -- Score changes: which fields changed, and by what kind of actor.
      SELECT a.changed_at, 'score_change',
             a.actor_display_name, d.call_name, c.name,
             e.id, c.id, c.trial_id,
             jsonb_build_object(
               'fields',
               CASE WHEN jsonb_typeof(a.changes) = 'object'
                    THEN (SELECT coalesce(jsonb_agg(k ORDER BY k), '[]'::jsonb)
                            FROM jsonb_object_keys(a.changes) AS k)
                    ELSE '[]'::jsonb END,
               'tier', a.actor_tier)
        FROM public.entry_score_audit a
        LEFT JOIN public.entries e ON e.id = a.entry_id
        LEFT JOIN public.dogs d ON d.id = e.dog_id
        LEFT JOIN public.classes c ON c.id = a.class_id
       WHERE a.show_id = p_show_id

      UNION ALL
      -- Results released to exhibitors.
      SELECT c.results_released_at, 'results_released',
             nullif(btrim(concat_ws(' ', rp.first_name, rp.last_name)), ''),
             NULL, c.name, NULL::uuid, c.id, c.trial_id, '{}'::jsonb
        FROM public.classes c
        JOIN public.trials tr ON tr.id = c.trial_id AND tr.show_id = p_show_id
        LEFT JOIN public.people rp ON rp.auth_user_id = c.results_released_by
       WHERE c.results_released_at IS NOT NULL

      UNION ALL
      -- Judge's initials.
      SELECT c.judge_signed_off_at, 'judge_signed_off',
             nullif(btrim(concat_ws(' ', jp.first_name, jp.last_name)), ''),
             NULL, c.name, NULL::uuid, c.id, c.trial_id, '{}'::jsonb
        FROM public.classes c
        JOIN public.trials tr ON tr.id = c.trial_id AND tr.show_id = p_show_id
        LEFT JOIN public.people jp ON jp.auth_user_id = c.judge_signed_off_by
       WHERE c.judge_signed_off_at IS NOT NULL

      UNION ALL
      -- Results sent to the registry.
      SELECT s.submitted_at, 'registry_sent',
             nullif(btrim(concat_ws(' ', sp.first_name, sp.last_name)), ''),
             NULL, NULL, NULL::uuid, NULL::uuid, s.trial_id,
             jsonb_build_object('organization', s.organization, 'status', s.status)
        FROM public.result_submissions s
        LEFT JOIN public.people sp ON sp.id = s.submitted_by
       WHERE s.show_id = p_show_id AND s.status IN ('sent', 'submitted')

      UNION ALL
      -- ... and taken back.
      SELECT s.withdrawn_at, 'registry_withdrawn',
             nullif(btrim(concat_ws(' ', wp.first_name, wp.last_name)), ''),
             NULL, NULL, NULL::uuid, NULL::uuid, s.trial_id,
             jsonb_build_object('organization', s.organization, 'reason', s.withdrawn_reason)
        FROM public.result_submissions s
        LEFT JOIN public.people wp ON wp.id = s.withdrawn_by
       WHERE s.show_id = p_show_id AND s.withdrawn_at IS NOT NULL

      UNION ALL
      -- Payments and refunds recorded in the ledger.
      SELECT p.created_at, 'payment',
             nullif(btrim(concat_ws(' ', pp.first_name, pp.last_name)), ''),
             d.call_name, c.name, e.id, c.id, c.trial_id,
             jsonb_build_object('payment_kind', p.kind, 'amount', p.amount,
                                'method', p.method, 'received_on', p.received_on)
        FROM public.show_payments p
        LEFT JOIN public.people pp ON pp.auth_user_id = p.recorded_by
        LEFT JOIN public.entries e ON e.id = p.entry_id
        LEFT JOIN public.dogs d ON d.id = e.dog_id
        LEFT JOIN public.classes c ON c.id = e.class_id
       WHERE p.show_id = p_show_id

      UNION ALL
      -- Incidents.
      SELECT i.occurred_at, 'incident',
             i.created_by_name, i.dog_name, c.name, i.entry_id, i.class_id, i.trial_id,
             jsonb_build_object('incident_type', i.incident_type, 'severity', i.severity,
                                'summary', i.summary)
        FROM public.show_incidents i
        LEFT JOIN public.classes c ON c.id = i.class_id
       WHERE i.show_id = p_show_id

      UNION ALL
      -- Emails sent for the show.
      SELECT m.created_at, 'email', NULL, NULL, NULL, NULL::uuid, NULL::uuid, NULL::uuid,
             jsonb_build_object('email_type', m.email_type, 'status', m.status,
                                'recipient', m.recipient_email)
        FROM public.email_log m
       WHERE m.show_id = p_show_id

      UNION ALL
      -- Show closed.
      SELECT sh.closed_at, 'show_closed', NULL, NULL, NULL, NULL::uuid, NULL::uuid, NULL::uuid,
             '{}'::jsonb
        FROM public.shows sh
       WHERE sh.id = p_show_id AND sh.closed_at IS NOT NULL

      UNION ALL
      -- Show reopened, with the reason the secretary gave.
      SELECT sh.reopened_at, 'show_reopened', NULL, NULL, NULL, NULL::uuid, NULL::uuid, NULL::uuid,
             jsonb_build_object('reason', n.reopen_reason)
        FROM public.shows sh
        LEFT JOIN public.show_close_notes n ON n.show_id = sh.id
       WHERE sh.id = p_show_id AND sh.reopened_at IS NOT NULL
    ) t
   WHERE t.occurred_at IS NOT NULL
   ORDER BY t.occurred_at DESC, t.kind
   LIMIT v_limit;
END;
$$;

COMMENT ON FUNCTION public.show_activity_timeline(uuid, integer) IS
  'MYK9-1948: read-only union of the records kept for a show, newest first. Show managers only. Writes nothing.';

REVOKE ALL ON FUNCTION public.show_activity_timeline(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.show_activity_timeline(uuid, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.show_activity_timeline(uuid, integer) TO service_role;

COMMIT;
