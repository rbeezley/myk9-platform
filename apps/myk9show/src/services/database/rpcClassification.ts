/**
 * MYK9-3227: which Supabase RPCs the read deadline (readDeadlineFetch.ts) applies to.
 *
 * Every RPC name the app calls is classified in exactly one of three sets, and
 * rpcClassification.test.ts fails when a name found in source is in none of them, so a new
 * RPC cannot silently skip the deadline (the gap that left heartbeats, the change probe and
 * the entitlement check unbounded in the 2026-12-18 Micro run).
 *
 * The split follows the database: READ_ONLY_RPCS are the functions declared STABLE (no
 * writes possible), checked against pg_proc.provolatile on 2026-12-18. Every other RPC (the writes, VOLATILE)
 * never gets a client deadline: a write cut off client-side can still commit and the
 * mutation queue would replay it. BACKGROUND_IDEMPOTENT_RPCS are VOLATILE but telemetry or
 * presence upserts that are safe to abandon: they get the deadline and no retry.
 *
 * get_show_email_content and count_blocking_entries_by_dog are VOLATILE only because their migrations
 * omitted STABLE; both are pure SELECTs, so they are deadlined as reads.
 *
 * Adding an RPC: a read goes in a set here; a write goes in WRITE_RPCS in test/ci/rpcWriteNames.ts
 * (test-only, so the list is not shipped to every phone).
 */

/** STABLE reads: deadlined. A POST rpc is never retried here (only GET and HEAD are). */
export const READ_ONLY_RPCS: ReadonlySet<string> = new Set([
  'admin_club_readiness',
  'audit_cron_vault_secrets',
  'can_accept_online_entry_payment',
  'can_change_dog_owner',
  'can_edit_dog',
  'can_edit_person',
  'class_entry_availability',
  'class_substitute_judge_offer',
  'get_public_show_fullness',
  'club_first_show_state',
  'club_publish_blockers',
  'club_show_payout_figures',
  'count_live_waitlist_entries',
  'count_paperwork_prints',
  'delete_preview',
  'desk_form_due_cents',
  'entry_results_caller_has_no_show_access',
  'entry_results_changed_since',
  'entry_results_delta',
  'financial_reconciliation_orders',
  'financial_reconciliation_payouts',
  'financial_reconciliation_summary',
  'financial_report_forms',
  'find_live_club_by_normalized_name',
  'get_account_today_entries',
  'get_admin_user_list',
  'get_club_admin_contacts',
  'get_club_admins',
  'get_club_follow_admin_state',
  'get_club_follow_state',
  'get_club_officials',
  'get_club_show_managers',
  'get_club_waiver_library',
  'get_deleted_classes',
  'get_deleted_dogs',
  'get_deleted_people',
  'get_deleted_person_role_history',
  'get_deleted_shows',
  'get_effective_permissions',
  'get_entries_for_export',
  'get_manager_judge_assignments',
  'get_message_class_entry_counts',
  'get_message_sender_names',
  'get_my_checkout_order',
  'get_my_club_membership_request_status',
  'get_my_entry_queue_places',
  'get_my_followed_clubs',
  'get_my_owned_dog_ids',
  'get_nationals_leaderboard_inputs',
  'get_own_entitlement_context',
  'get_person_sign_in_status',
  'get_presence_day',
  'get_presence_summary',
  'get_secretary_live_entry_count',
  'get_show_class_availability',
  'get_show_class_hide_counts',
  'can_manage_show',
  'derive_registry_id',
  'is_show_club_admin',
  'is_trial_secretary',
  'count_blocking_entries_by_dog',
  'get_show_email_content',
  'person_email_lock_facts',
  'get_show_class_judge_day_availability',
  'get_show_club_admin_contacts',
  'get_show_club_officers',
  'get_show_committee',
  'get_show_email_delivery_history',
  'get_show_entry_counts',
  'get_show_judge_day_capacity_for_manager',
  'get_show_judges',
  'get_show_officials',
  'get_show_waitlist_state_for_manager',
  'get_show_waiver_acceptances',
  'get_show_waivers',
  'get_shows_class_hide_counts',
  'get_shows_judges',
  'get_user_permissions',
  'get_user_roles',
  'get_visible_person_ids_by_role',
  'get_visible_person_roles',
  'get_waiver_acceptance_text',
  'is_club_admin',
  'is_platform_admin',
  'is_show_secretary',
  'is_site_admin',
  'list_club_membership_requests',
  'list_club_role_requests',
  'list_cron_vault_secret_refs',
  'list_open_refused_scores',
  'list_waitlist_offer_candidates',
  'manageable_show_ids',
  'person_live_id',
  'person_merge_preview',
  'quote_class_change_fees',
  'quote_class_change_fees_batch',
  'recorded_entry_handler_junior_flags',
  'registry_identity_taken',
  'replication_changes_since',
  'replication_class_bundle',
  'ringside_claim_generation_current',
  'show_activity_timeline',
  'show_dogs_limited_view',
  'show_draw_period_ended',
  'show_entry_phase',
  'show_publish_blockers',
  'shows_card_entries_paused',
  'tv_board_entries',
  'tv_class_entry_counts',
  'user_has_permission',
  'validate_passcode',
  'volunteer_offer_status',
]);

/** Idempotent presence/telemetry writes: deadlined, never retried. */
export const BACKGROUND_IDEMPOTENT_RPCS: ReadonlySet<string> = new Set([
  'clear_ringside_session_presence',
  'record_app_heartbeat',
  'record_signed_out_heartbeat',
  'upsert_ringside_session',
]);
