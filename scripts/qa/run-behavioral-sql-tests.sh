#!/usr/bin/env bash
# Run the launch-critical behavioral SQL contracts against a local migrated
# Supabase database. The loopback guard makes it impossible to point this
# harness at a shared staging or production database.

set -Eeuo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
TEST_DIR="$REPO_ROOT/supabase/tests"
DATABASE_URL="${MYK9_BEHAVIORAL_SQL_DATABASE_URL:-}"

if [ -z "$DATABASE_URL" ]; then
  echo "FAIL: MYK9_BEHAVIORAL_SQL_DATABASE_URL is required." >&2
  exit 1
fi

# Any loopback port, so each worktree's stack can run at once; nothing else.
# Anchored with no query string: libpq options such as `?hostaddr=` or
# `?host=` would otherwise redirect a loopback-looking URL to another server.
LOOPBACK_URL_RE='^postgresql://postgres:postgres@(127\.0\.0\.1|localhost):([0-9]{1,5})/postgres$'
if ! [[ "$DATABASE_URL" =~ $LOOPBACK_URL_RE ]] ||
  [ "${BASH_REMATCH[2]}" -lt 1 ] || [ "${BASH_REMATCH[2]}" -gt 65535 ]; then
  echo "FAIL: behavioral SQL tests require a local loopback database URL" >&2
  echo "      (postgresql://postgres:postgres@127.0.0.1:<port>/postgres or localhost:<port>)." >&2
  exit 1
fi

if ! command -v psql >/dev/null 2>&1; then
  echo "FAIL: psql is required for behavioral SQL tests." >&2
  exit 1
fi

# Explicit, not a glob: a test file added to supabase/tests/ without a line here
# never executes and reads as coverage. Register new tests here AND in
# launchCriticalSqlTests in run-behavioral-sql-tests.test.ts.
#
# This list is EXHAUSTIVE, not curated: every .sql file in supabase/tests/ must
# appear. The contract test asserts the two lists agree with EACH OTHER, so a
# file absent from BOTH still passes green — that gap left four tests dormant
# until 2026-07-31 (MYK9-130). A directory-coverage assertion now closes it.
TEST_FILES=(
  "$TEST_DIR/myk9_939_nullable_entry_ownership_test.sql"
  "$TEST_DIR/myk9_3045_entry_draw_test.sql"
  "$TEST_DIR/myk9_3064_club_waivers_test.sql"
  "$TEST_DIR/myk9_3069_club_follows_test.sql"
  "$TEST_DIR/myk9_3045_entry_draw_intake_test.sql"
  "$TEST_DIR/myk9_3045_enforce_draw_admission_test.sql"
  "$TEST_DIR/myk9_3072_draw_cart_recovery_test.sql"
  "$TEST_DIR/myk9_3073_waitlist_cap_bypass_test.sql"
  "$TEST_DIR/myk9_3072_mailed_draw_entries_test.sql"
  "$TEST_DIR/myk9_3406_mail_in_offer_fee_test.sql"
  "$TEST_DIR/myk9_3091_draw_period_end_test.sql"
  "$TEST_DIR/myk9_3070_draw_window_minimum_test.sql"
  "$TEST_DIR/myk9_3128_club_venue_profiles_test.sql"
  "$TEST_DIR/myk9_3095_exhibitor_show_notes_test.sql"
  "$TEST_DIR/admin_soft_deleted_show_visibility_test.sql"
  "$TEST_DIR/anonymous_session_read_scope_test.sql"
  "$TEST_DIR/askq_quota_reservation_test.sql"
  "$TEST_DIR/registry_deadline_reminders_claim_test.sql"
  "$TEST_DIR/support_ticket_question_tag_guard_test.sql"
  "$TEST_DIR/class_hide_count_gating_test.sql"
  "$TEST_DIR/class_status_auto_derivation_test.sql"
  "$TEST_DIR/class_actual_times_from_scoring_test.sql"
  "$TEST_DIR/class_lifecycle_absent_parity_test.sql"
  "$TEST_DIR/checkout_confirmation_on_insert_test.sql"
  "$TEST_DIR/club_access_request_approval_test.sql"
  "$TEST_DIR/request_new_club_test.sql"
  "$TEST_DIR/club_secretary_grant_test.sql"
  "$TEST_DIR/myk9_2286_premium_generations_asca_test.sql"
  "$TEST_DIR/club_show_managers_visibility_test.sql"
  "$TEST_DIR/myk9_2209_club_admin_grant_revoke_test.sql"
  "$TEST_DIR/myk9_2208_show_club_admin_contacts_test.sql"
  "$TEST_DIR/myk9_2217_club_admin_contacts_test.sql"
  "$TEST_DIR/club_officials_visibility_test.sql"
  "$TEST_DIR/club_delete_restrict_test.sql"
  "$TEST_DIR/stripe_ledger_fks_restrict_test.sql"
  "$TEST_DIR/create_show_with_children_tenant_isolation_test.sql"
  "$TEST_DIR/create_show_with_children_trial_timezone_test.sql"
  "$TEST_DIR/account_today_entries_show_timezone_test.sql"
  "$TEST_DIR/create_show_with_children_junior_fee_test.sql"
  "$TEST_DIR/entries_insert_show_scope_test.sql"
  "$TEST_DIR/myk9_1886_show_club_admin_one_rule_test.sql"
  "$TEST_DIR/enrollments_select_club_scope_test.sql"
  "$TEST_DIR/myk9_1601_entry_form_notes_test.sql"
  "$TEST_DIR/myk9_1634_enrollment_total_derived_test.sql"
  "$TEST_DIR/myk9_1634_submission_status_test.sql"
  "$TEST_DIR/myk9_1637_card_money_received_test.sql"
  "$TEST_DIR/myk9_1961_refunded_fee_not_owed_test.sql"
  "$TEST_DIR/myk9_2710_financial_report_forms_test.sql"
  "$TEST_DIR/myk9_1966_desk_addon_onto_held_money_test.sql"
  "$TEST_DIR/myk9_2520_desk_payment_refusal_test.sql"
  "$TEST_DIR/myk9_1930_late_entry_gets_form_test.sql"
  "$TEST_DIR/show_publish_gate_trigger_test.sql"
  "$TEST_DIR/club_authorization_gate_test.sql"
  "$TEST_DIR/myk9_979_online_entries_switch_test.sql"
  "$TEST_DIR/myk9_2163_publish_needs_payouts_test.sql"
  "$TEST_DIR/myk9_2291_club_template_asca_facts_test.sql"
  "$TEST_DIR/myk9_2292_judge_affiliation_test.sql"
  "$TEST_DIR/myk9_2294_set_judge_affiliation_test.sql"
  "$TEST_DIR/myk9_2197_show_publish_blockers_test.sql"
  "$TEST_DIR/myk9_2192_show_card_entries_paused_test.sql"
  "$TEST_DIR/myk9_2199_club_first_show_published_test.sql"
  "$TEST_DIR/myk9_2418_email_content_authz_soft_delete_test.sql"
  "$TEST_DIR/myk9_2524_admin_club_readiness_test.sql"
  "$TEST_DIR/myk9_2054_own_premium_unpublish_test.sql"
  "$TEST_DIR/myk9_909_club_creator_select_test.sql"
  "$TEST_DIR/myk9_952_demo_clubs_listing_test.sql"
  "$TEST_DIR/club_routed_role_requests_test.sql"
  "$TEST_DIR/club_membership_requests_test.sql"
  "$TEST_DIR/myk9_727_role_request_review_lock_test.sql"
  "$TEST_DIR/myk9_681_access_request_email_jobs_test.sql"
  "$TEST_DIR/myk9_737_class_results_push_test.sql"
  "$TEST_DIR/myk9_781_platform_settings_singleton_test.sql"
  "$TEST_DIR/myk9_824_submit_entries_handler_owner_fallback_test.sql"
  "$TEST_DIR/club_members_own_row_test.sql"
  "$TEST_DIR/myk9_2045_club_officers_typed_name_test.sql"
  "$TEST_DIR/myk9_2064_event_committee_test.sql"
  "$TEST_DIR/myk9_2650_replace_show_committee_test.sql"
  "$TEST_DIR/myk9_2067_show_judges_city_test.sql"
  "$TEST_DIR/myk9_3030_get_shows_judges_set_based_test.sql"
  "$TEST_DIR/entries_manager_policy_hashable_test.sql"
  "$TEST_DIR/entry_requires_dog_registration_test.sql"
  "$TEST_DIR/emergency_packet_handler_identity_test.sql"
  "$TEST_DIR/anon_tv_entry_soft_delete_test.sql"
  "$TEST_DIR/judge_assignment_private_read_test.sql"
  "$TEST_DIR/myk9_2577_judge_assignments_select_hoist_test.sql"
  "$TEST_DIR/myk9_2905_armbands_select_hoist_test.sql"
  "$TEST_DIR/myk9_2908_waitlist_select_hoist_test.sql"
  "$TEST_DIR/myk9_2916_classes_select_hoist_test.sql"
  "$TEST_DIR/myk9_3337_trials_select_hoist_test.sql"
  "$TEST_DIR/myk9_1540_nationals_leaderboard_inputs_test.sql"
  "$TEST_DIR/judge_assignment_touches_class_test.sql"
  "$TEST_DIR/myk9_1300_armbands_updated_at_test.sql"
  "$TEST_DIR/myk9_2040_reacceptance_new_confirmation_test.sql"
  "$TEST_DIR/judge_qualification_rpc_authorization_test.sql"
  "$TEST_DIR/judge_qualification_suspension_preserved_test.sql"
  "$TEST_DIR/myk9_833_judge_draft_show_visibility_test.sql"
  "$TEST_DIR/myk9_819_passcode_draft_visibility_test.sql"
  "$TEST_DIR/myk9_841_staff_on_behalf_entries_accepted_test.sql"
  "$TEST_DIR/myk9_878_price_entry_fee_test.sql"
  "$TEST_DIR/myk9_878_submit_entries_junior_fee_test.sql"
  "$TEST_DIR/myk9_879_junior_declaration_test.sql"
  "$TEST_DIR/myk9_854_dogs_select_show_scoped_secretary_test.sql"
  "$TEST_DIR/myk9_3411_directory_after_club_approval_test.sql"
  "$TEST_DIR/myk9_3438_judge_assignment_same_show_test.sql"
  "$TEST_DIR/dogs_update_secretary_created_dogs_test.sql"
  "$TEST_DIR/people_update_secretary_created_people_test.sql"
  "$TEST_DIR/office_admin_rls_test.sql"
  "$TEST_DIR/one_registry_per_show_test.sql"
  "$TEST_DIR/myk9_1008_show_requires_club_test.sql"
  "$TEST_DIR/cross_club_policy_authorization_test.sql"
  "$TEST_DIR/entry_status_history_rls_test.sql"
  "$TEST_DIR/move_up_supersession_test.sql"
  "$TEST_DIR/myk9_3159_move_up_refuses_full_class_test.sql"
  "$TEST_DIR/myk9_639_payment_link_order_owner_read_test.sql"
  "$TEST_DIR/entry_views_soft_delete_test.sql"
  "$TEST_DIR/image_storage_upsert_rls_test.sql"
  "$TEST_DIR/myk9_694_premium_published_rls_test.sql"
  "$TEST_DIR/myk9_2216_premium_snapshot_org_test.sql"
  "$TEST_DIR/myk9_114_entry_access_context_test.sql"
  "$TEST_DIR/myk9_126_class_result_visibility_parity_test.sql"
  "$TEST_DIR/myk9_169_role_boundaries_test.sql"
  "$TEST_DIR/myk9_469_public_select_row_scope_test.sql"
  "$TEST_DIR/myk9_470_scoped_role_predicates_test.sql"
  "$TEST_DIR/myk9_472_view_write_grants_test.sql"
  "$TEST_DIR/myk9_474_public_judge_names_test.sql"
  "$TEST_DIR/myk9_691_update_show_style_test.sql"
  "$TEST_DIR/myk9_740_ringside_replay_idempotent_test.sql"
  "$TEST_DIR/myk9_1754_entry_score_audit_test.sql"
  "$TEST_DIR/myk9_1759_score_audit_trigger_test.sql"
  "$TEST_DIR/myk9_1086_ringside_update_class_test.sql"
  "$TEST_DIR/myk9_1098_ringside_update_class_area_times_test.sql"
  "$TEST_DIR/myk9_1513_class_ring_phase_test.sql"
  "$TEST_DIR/myk9_1945_show_close_reopen_storage_test.sql"
  "$TEST_DIR/myk9_1945_show_close_notes_test.sql"
  "$TEST_DIR/myk9_1625_ringside_class_num_areas_test.sql"
  "$TEST_DIR/myk9_677_show_payments_ledger_test.sql"
  "$TEST_DIR/myk9_677_submit_entries_payment_test.sql"
  "$TEST_DIR/myk9_3140_group_payment_note_test.sql"
  "$TEST_DIR/myk9_773_inherited_refund_follows_payment_test.sql"
  "$TEST_DIR/myk9_773_online_paid_server_cascade_test.sql"
  "$TEST_DIR/notification_preferences_sms_rls_test.sql"
  "$TEST_DIR/paperwork_prints_rls_test.sql"
  "$TEST_DIR/placement_soft_delete_ranking_test.sql"
  "$TEST_DIR/pre_rule_table_grants_test.sql"
  "$TEST_DIR/show_officials_label_not_permission_test.sql"
  "$TEST_DIR/myk9_3226_rls_advisor_cleanup_test.sql"
  "$TEST_DIR/myk9_2065_official_premium_mailing_address_test.sql"
  "$TEST_DIR/myk9_2204_show_officials_phone_test.sql"
  "$TEST_DIR/show_announcements_scope_test.sql"
  "$TEST_DIR/show_message_tenant_isolation_test.sql"
  "$TEST_DIR/message_sender_names_test.sql"
  "$TEST_DIR/show_organization_immutability_test.sql"
  "$TEST_DIR/pull_refund_decision_rls_test.sql"
  "$TEST_DIR/rbac_access_lookup_authorization_test.sql"
  "$TEST_DIR/recoverable_show_access_codes_test.sql"
  "$TEST_DIR/ringside_containment_test.sql"
  "$TEST_DIR/self_checkin_entry_test.sql"
  "$TEST_DIR/myk9_1396_check_in_before_pull_trigger_test.sql"
  "$TEST_DIR/submit_entries_started_class_test.sql"
  "$TEST_DIR/submit_entries_day_of_show_flag_test.sql"
  "$TEST_DIR/entry_window_times_test.sql"
  "$TEST_DIR/myk9_3065_day_of_entries_test.sql"
  "$TEST_DIR/myk9_3282_move_show_trial_days_test.sql"
  "$TEST_DIR/myk9_3098_early_discount_price_test.sql"
  "$TEST_DIR/myk9_2685_one_waitlist_path_test.sql"
  "$TEST_DIR/myk9_3059_waitlist_limit_and_close_test.sql"
  "$TEST_DIR/myk9_3355_show_total_entry_limit_test.sql"
  "$TEST_DIR/myk9_3368_public_show_fullness_test.sql"
  "$TEST_DIR/myk9_3077_manager_waitlist_state_test.sql"
  "$TEST_DIR/sign_in_email_invariant_test.sql"
  "$TEST_DIR/myk9_710_people_identity_guard_test.sql"
  "$TEST_DIR/myk9_711_712_status_and_signup_grants_test.sql"
  "$TEST_DIR/myk9_660_667_manager_reads_catalog_writes_test.sql"
  "$TEST_DIR/myk9_664_people_private_test.sql"
  "$TEST_DIR/myk9_705_656_class_entry_availability_test.sql"
  "$TEST_DIR/myk9_753_class_judge_day_availability_test.sql"
  "$TEST_DIR/subscription_entitlement_grants_test.sql"
  "$TEST_DIR/support_triage_atomic_send_test.sql"
  "$TEST_DIR/support_ticket_creation_atomicity_test.sql"
  "$TEST_DIR/support_private_notes_test.sql"
  "$TEST_DIR/show_email_delivery_history_test.sql"
  "$TEST_DIR/myk9_1977_judge_record_delivery_history_test.sql"
  "$TEST_DIR/soft_delete_dog_cascade_test.sql"
  "$TEST_DIR/force_delete_dog_test.sql"
  "$TEST_DIR/myk9_607_608_dog_delete_audit_restore_test.sql"
  "$TEST_DIR/crud_standard_soft_delete_restore_test.sql"
  "$TEST_DIR/crud_standard_delete_preview_test.sql"
  "$TEST_DIR/myk9_921_show_managed_person_deleted_by_test.sql"
  "$TEST_DIR/myk9_934_person_delete_self_or_admin_test.sql"
  "$TEST_DIR/myk9_946_create_dog_ownership_test.sql"
  "$TEST_DIR/myk9_876_874_refund_request_claims_test.sql"
  "$TEST_DIR/myk9_981_closed_refund_request_releases_cart_test.sql"
  "$TEST_DIR/myk9_968_payment_link_offer_resolves_atomically_test.sql"
  "$TEST_DIR/myk9_1003_waitlist_auto_offer_test.sql"
  "$TEST_DIR/myk9_1460_timezone_names_snapshot_test.sql"
  "$TEST_DIR/myk9_1388_club_delete_deactivates_club_roles_test.sql"
  "$TEST_DIR/myk9_1000_count_live_waitlist_entries_test.sql"
  "$TEST_DIR/myk9_2080_count_paperwork_prints_test.sql"
  "$TEST_DIR/myk9_1001_waitlist_offer_withdrawn_test.sql"
  "$TEST_DIR/myk9_1002_waitlist_offer_message_deadline_test.sql"
  "$TEST_DIR/myk9_1988_waitlist_offer_refills_spot_test.sql"
  "$TEST_DIR/myk9_997_platform_income_club_funded_refunds_test.sql"
  "$TEST_DIR/myk9_941_dog_registrations_co_owner_writes_test.sql"
  "$TEST_DIR/myk9_923_entries_refuse_deleted_parent_test.sql"
  "$TEST_DIR/myk9_1596_admin_delete_override_test.sql"
  "$TEST_DIR/myk9_3114_show_delete_money_guard_test.sql"
  "$TEST_DIR/myk9_1753_flagged_pull_test.sql"
  "$TEST_DIR/myk9_1757_pull_source_test.sql"
  "$TEST_DIR/myk9_1911_self_checkin_expected_status_test.sql"
  "$TEST_DIR/myk9_980_move_up_pending_and_reentry_test.sql"
  "$TEST_DIR/myk9_1265_change_class_check_in_test.sql"
  "$TEST_DIR/myk9_964_replayable_cart_fulfillment_test.sql"
  "$TEST_DIR/myk9_2672_online_entry_handler_name_test.sql"
  "$TEST_DIR/myk9_2753_waitlist_handler_name_test.sql"
  "$TEST_DIR/myk9_2632_show_operator_rule_test.sql"
  "$TEST_DIR/myk9_2789_refuse_unrecordable_desk_money_test.sql"
  "$TEST_DIR/myk9_2790_free_entry_waived_test.sql"
  "$TEST_DIR/myk9_1012_hold_spots_at_pay_test.sql"
  "$TEST_DIR/myk9_1020_judge_day_in_ring_test.sql"
  "$TEST_DIR/myk9_1005_manager_judge_day_capacity_test.sql"
  "$TEST_DIR/myk9_1018_capacity_override_server_marker_test.sql"
  "$TEST_DIR/myk9_1019_show_wide_allow_waitlist_test.sql"
  "$TEST_DIR/myk9_1030_judge_sign_off_test.sql"
  "$TEST_DIR/myk9_1045_results_verified_test.sql"
  "$TEST_DIR/myk9_1059_creation_attribution_test.sql"
  "$TEST_DIR/myk9_1117_registration_date_test.sql"
  "$TEST_DIR/myk9_1151_merge_sibling_registrations_test.sql"
  "$TEST_DIR/myk9_1071_registration_people_versions_test.sql"
  "$TEST_DIR/myk9_963_unfulfilled_charge_refund_test.sql"
  "$TEST_DIR/myk9_969_results_privacy_test.sql"
  "$TEST_DIR/myk9_1369_entry_results_changed_since_test.sql"
  "$TEST_DIR/myk9_1476_caller_access_epoch_test.sql"
  "$TEST_DIR/myk9_1521_changed_since_caller_access_test.sql"
  "$TEST_DIR/myk9_1517_show_dogs_limited_view_test.sql"
  "$TEST_DIR/myk9_822_blocking_entries_rpc_test.sql"
  "$TEST_DIR/myk9_3261_owned_dog_ids_rpc_test.sql"
  "$TEST_DIR/myk9_970_role_onboarding_test.sql"
  "$TEST_DIR/user_roles_show_manager_read_test.sql"
  "$TEST_DIR/myk9_1514_trials_auto_complete_stale_classes_test.sql"
  "$TEST_DIR/myk9_1701_claim_push_subscription_test.sql"
  "$TEST_DIR/withdraw_own_entry_test.sql"
  "$TEST_DIR/myk9_2932_query_speed_snapshots_test.sql"
  "$TEST_DIR/myk9_3023_peak_simultaneous_users_test.sql"
  "$TEST_DIR/myk9_3351_presence_day_test.sql"
  "$TEST_DIR/myk9_3351_signed_out_devices_test.sql"
  "$TEST_DIR/myk9_2953_calendar_feed_token_authorization_test.sql"
  "$TEST_DIR/myk9_2953_admin_only_rpc_authorization_test.sql"
  "$TEST_DIR/myk9_2953_remaining_function_role_matrix_test.sql"
  "$TEST_DIR/myk9_2957_internal_function_grants_test.sql"
  "$TEST_DIR/myk9_2955_private_table_exposure_test.sql"
  "$TEST_DIR/withdraw_or_pull_own_entry_test.sql"
  "$TEST_DIR/myk9_1929_class_change_request_test.sql"
  "$TEST_DIR/myk9_2122_undo_class_change_keeps_request_test.sql"
  "$TEST_DIR/myk9_2571_quote_class_change_fees_test.sql"
  "$TEST_DIR/myk9_2349_reverse_move_up_area5_element_guard_test.sql"
  "$TEST_DIR/myk9_778_no_owner_withdraw_after_show_completed_test.sql"
  "$TEST_DIR/myk9_2553_completed_show_staff_writes_test.sql"
  "$TEST_DIR/myk9_719_scratch_requested_retired_test.sql"
  "$TEST_DIR/update_own_entry_jump_height_test.sql"
  "$TEST_DIR/myk9_995_my_entry_queue_places_test.sql"
  "$TEST_DIR/myk9_3260_entry_results_inline_parity_test.sql"
  "$TEST_DIR/myk9_3264_entry_results_delta_test.sql"
  "$TEST_DIR/myk9_3336_per_row_sql_parity_test.sql"
  "$TEST_DIR/myk9_2631_run_order_sql_readers_test.sql"
  "$TEST_DIR/myk9_2770_withdrawn_result_settles_test.sql"
  "$TEST_DIR/myk9_1969_place_in_line_claim_state_test.sql"
  "$TEST_DIR/myk9_3080_class_progress_test.sql"
  "$TEST_DIR/myk9_1963_entry_receipt_marker_test.sql"
  "$TEST_DIR/myk9_2088_confirmation_claim_lease_test.sql"
  "$TEST_DIR/myk9_2341_server_only_column_guards_test.sql"
  "$TEST_DIR/myk9_1048_submit_entries_next_run_order_test.sql"
  "$TEST_DIR/myk9_1010_owner_address_required_test.sql"
  "$TEST_DIR/myk9_1010_fill_entry_owner_address_test.sql"
  "$TEST_DIR/update_entry_handler_for_entry_management_test.sql"
  "$TEST_DIR/seed_demo_paid_stray_guard_test.sql"
  "$TEST_DIR/seed_demo_paid_stray_guard_scopes_test.sql"
  "$TEST_DIR/seed_demo_cascade_children_test.sql"
  "$TEST_DIR/myk9_731_restore_show_day_fixture_test.sql"
  "$TEST_DIR/myk9_731_restore_show_day_fixture_containment_test.sql"
  "$TEST_DIR/myk9_1162_registry_identity_taken_test.sql"
  "$TEST_DIR/myk9_1162_held_entries_packet_test.sql"
  "$TEST_DIR/myk9_2389_packet_input_entry_statuses_test.sql"
  "$TEST_DIR/myk9_1162_held_entries_ringside_test.sql"
  "$TEST_DIR/myk9_2977_ringside_show_id_fallback_test.sql"
  "$TEST_DIR/myk9_1162_lifecycle_registration_number_needed_test.sql"
  "$TEST_DIR/myk9_1212_claim_registration_number_needed_job_test.sql"
  "$TEST_DIR/myk9_1208_step_up_reauth_test.sql"
  "$TEST_DIR/myk9_1235_club_registry_numbers_test.sql"
  "$TEST_DIR/myk9_1254_lifecycle_jobs_column_acl_test.sql"
  "$TEST_DIR/myk9_2076_results_available_email_test.sql"
  "$TEST_DIR/myk9_2124_show_changed_email_jobs_test.sql"
  "$TEST_DIR/myk9_2125_judge_changed_email_jobs_test.sql"
  "$TEST_DIR/myk9_2126_entry_changed_email_jobs_test.sql"
  "$TEST_DIR/myk9_2127_show_cancelled_email_jobs_test.sql"
  "$TEST_DIR/myk9_2161_substitute_judge_emails_test.sql"
  "$TEST_DIR/myk9_2347_email_job_lease_guard_test.sql"
  "$TEST_DIR/myk9_3209_email_work_waiting_test.sql"
  "$TEST_DIR/myk9_3210_cron_start_offsets_test.sql"
  "$TEST_DIR/myk9_2160_show_changed_pending_payment_test.sql"
  "$TEST_DIR/myk9_2490_show_changed_location_test.sql"
  "$TEST_DIR/myk9_2170_payout_brake_test.sql"
  "$TEST_DIR/myk9_2195_payout_paid_destination_test.sql"
  "$TEST_DIR/myk9_2182_payout_approval_reminders_test.sql"
  "$TEST_DIR/myk9_1959_first_payout_hold_test.sql"
  "$TEST_DIR/myk9_2402_operator_page_channel_test.sql"
  "$TEST_DIR/myk9_2402_operator_page_lease_test.sql"
  "$TEST_DIR/myk9_2402_report_show_day_problem_test.sql"
  "$TEST_DIR/myk9_2847_payout_waiting_page_test.sql"
  "$TEST_DIR/myk9_2017_refused_scores_test.sql"
  "$TEST_DIR/myk9_1948_show_activity_timeline_test.sql"
  "$TEST_DIR/myk9_2454_club_show_payout_figures_test.sql"
  "$TEST_DIR/myk9_2539_site_admin_club_reconciliation_test.sql"
  "$TEST_DIR/myk9_2131_show_dates_from_trials_test.sql"
  "$TEST_DIR/myk9_2099_refund_decision_removed_absent_test.sql"
  "$TEST_DIR/myk9_2001_pull_out_money_emails_test.sql"
  "$TEST_DIR/myk9_2249_refund_denied_email_test.sql"
  "$TEST_DIR/myk9_2736_desk_no_refund_test.sql"
  "$TEST_DIR/myk9_2806_desk_refund_one_class_test.sql"
  "$TEST_DIR/myk9_2120_class_time_limit_set_at_test.sql"
  "$TEST_DIR/myk9_2378_no_duplicate_classes_in_trial_test.sql"
  "$TEST_DIR/myk9_2608_missing_expiry_notice_test.sql"
  "$TEST_DIR/myk9_1310_approval_authorizes_club_test.sql"
  "$TEST_DIR/myk9_1315_club_awaiting_authorization_notice_test.sql"
  "$TEST_DIR/myk9_1395_club_awaiting_authorization_rate_limit_test.sql"
  "$TEST_DIR/myk9_1309_seed_fixture_functions_test.sql"
  "$TEST_DIR/myk9_1311_show_entry_counts_test.sql"
  "$TEST_DIR/myk9_1409_role_permission_rpcs_test.sql"
  "$TEST_DIR/myk9_1407_comp_keeps_paid_status_test.sql"
  "$TEST_DIR/myk9_1327_set_class_judge_test.sql"
  "$TEST_DIR/myk9_1327_one_judge_per_class_test.sql"
  "$TEST_DIR/myk9_1472_hard_delete_show_money_guards_test.sql"
  "$TEST_DIR/myk9_1588_hard_delete_show_reauth_test.sql"
  "$TEST_DIR/myk9_1473_coin_flip_tie_order_test.sql"
  "$TEST_DIR/myk9_1563_merge_user_preferences_test.sql"
  "$TEST_DIR/myk9_1863_cancelled_class_writes_test.sql"
  "$TEST_DIR/myk9_3356_cancelled_shows_public_test.sql"
  "$TEST_DIR/myk9_1950_per_judge_passcodes_test.sql"
  "$TEST_DIR/myk9_2005_qualified_time_test.sql"
  "$TEST_DIR/myk9_3130_placement_rule_parity_test.sql"
  "$TEST_DIR/myk9_1975_junior_fee_limit_test.sql"
  "$TEST_DIR/myk9_1931_class_fee_wins_test.sql"
  "$TEST_DIR/myk9_2455_heal_cart_fees_test.sql"
  "$TEST_DIR/myk9_2340_cart_totals_from_items_test.sql"
  "$TEST_DIR/myk9_2541_stripe_fee_backfill_test.sql"
  "$TEST_DIR/myk9_2559_person_sign_in_status_test.sql"
  "$TEST_DIR/myk9_1957_stripe_nightly_reconcile_test.sql"
  "$TEST_DIR/myk9_2432_result_submission_withdraw_test.sql"
  "$TEST_DIR/myk9_2497_duplicate_subscription_refund_test.sql"
  "$TEST_DIR/golden_replay_trial_27835_test.sql"
  "$TEST_DIR/myk9_2604_admin_user_list_grant_expiry_test.sql"
  "$TEST_DIR/myk9_2633_send_functions_show_rule_test.sql"
  "$TEST_DIR/myk9_2598_premium_included_switch_test.sql"
  "$TEST_DIR/myk9_2598_premium_included_on_test.sql"
  "$TEST_DIR/myk9_2786_entry_is_finished_test.sql"
  "$TEST_DIR/myk9_2333_volunteer_rows_same_show_test.sql"
  "$TEST_DIR/myk9_2331_volunteer_self_offer_test.sql"
  "$TEST_DIR/myk9_2845_payout_run_record_test.sql"
  "$TEST_DIR/myk9_2846_waitlisted_entry_status_test.sql"
  "$TEST_DIR/myk9_2883_person_merge_schema_test.sql"
  "$TEST_DIR/myk9_2884_person_merge_preview_test.sql"
  "$TEST_DIR/myk9_2885_person_merge_run_test.sql"
  "$TEST_DIR/myk9_2886_person_merge_undo_test.sql"
  "$TEST_DIR/myk9_2887_person_merge_late_writes_test.sql"
  "$TEST_DIR/myk9_2899_submit_entries_merged_handler_test.sql"
  "$TEST_DIR/myk9_3017_replication_changes_since_test.sql"
  "$TEST_DIR/myk9_3244_replication_class_bundle_test.sql"
  "$TEST_DIR/myk9_3341_entry_trigger_guards_test.sql"
  "$TEST_DIR/schema_security_invariants_test.sql"
)

# MYK9-1659: optional file arguments run ONLY those registered tests, against the
# same loopback guard. The planted-bug audit uses this to run the placement tests
# per mutant (scripts/qa/planted-bugs/run.ts --kind ci). No arguments keeps the
# full-suite behavior above, concurrency harness included. An argument must name
# a file already in TEST_FILES (bare name or supabase/tests/<name>), so this can
# never execute a path the exhaustive list does not own.
FILTERED=0
if [ "$#" -gt 0 ]; then
  FILTERED=1
  SELECTED=()
  for arg in "$@"; do
    wanted="$TEST_DIR/$(basename "$arg")"
    found=0
    for registered in "${TEST_FILES[@]}"; do
      if [ "$registered" = "$wanted" ]; then found=1; fi
    done
    if [ "$found" -ne 1 ] || [[ "$arg" != "$(basename "$arg")" && "$arg" != "supabase/tests/$(basename "$arg")" ]]; then
      echo "FAIL: $arg is not a registered behavioral SQL test." >&2
      exit 1
    fi
    SELECTED+=("$wanted")
  done
  TEST_FILES=("${SELECTED[@]}")
fi

for test_file in "${TEST_FILES[@]}"; do
  if [ ! -f "$test_file" ]; then
    echo "FAIL: missing behavioral SQL test $test_file." >&2
    exit 1
  fi
  echo "── $(basename "$test_file") ──"
  psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -f "$test_file"
done

# MYK9-1472: two-session races against hard_delete_show's row locks, lock
# timeout, deadlock and FK-DDL ordering. The fake-psql contract test skips it.
if [ "$FILTERED" = "1" ]; then
  echo "SKIP: hard-delete concurrency harness (named test files only)"
elif [ "${MYK9_SKIP_HARD_DELETE_CONCURRENCY:-0}" = "1" ]; then
  echo "SKIP: local hard-delete concurrency harness (source-contract test mode)"
else
  MYK9_BEHAVIORAL_SQL_DATABASE_URL="$DATABASE_URL" \
    bash "$REPO_ROOT/scripts/qa/hard-delete-show-concurrency.sh"
fi

# MYK9-2212: two-session proof of the authorization re-check after the per-club lock in
# grant_club_admin / revoke_club_admin. Same gating as the harness above.
if [ "$FILTERED" = "1" ]; then
  echo "SKIP: club-admin re-check concurrency harness (named test files only)"
elif [ "${MYK9_SKIP_HARD_DELETE_CONCURRENCY:-0}" = "1" ]; then
  echo "SKIP: local club-admin re-check concurrency harness (source-contract test mode)"
else
  MYK9_BEHAVIORAL_SQL_DATABASE_URL="$DATABASE_URL" \
    bash "$REPO_ROOT/scripts/qa/club-admin-recheck-concurrency.sh"
fi

# MYK9-2340: two sessions inserting into one cart in a forced lock order; both must land and
# count in the derived subtotal (no deadlock, no lost line). Same gating as the harnesses above.
if [ "$FILTERED" = "1" ]; then
  echo "SKIP: cart-totals concurrency harness (named test files only)"
elif [ "${MYK9_SKIP_HARD_DELETE_CONCURRENCY:-0}" = "1" ]; then
  echo "SKIP: local cart-totals concurrency harness (source-contract test mode)"
else
  MYK9_BEHAVIORAL_SQL_DATABASE_URL="$DATABASE_URL" \
    bash "$REPO_ROOT/scripts/qa/cart-totals-concurrency.sh"
fi

echo "BEHAVIORAL SQL TESTS PASSED (${#TEST_FILES[@]} files)"