import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

import { describe, expect, it } from 'vitest';

const repositoryRoot = resolve(import.meta.dirname, '../..');
const runner = resolve(repositoryRoot, 'scripts/qa/run-behavioral-sql-tests.sh');
const workflow = readFileSync(resolve(repositoryRoot, '.github/workflows/ci.yml'), 'utf8');
const pullRefundFixture = readFileSync(
  resolve(repositoryRoot, 'supabase/tests/pull_refund_decision_rls_test.sql'),
  'utf8'
);
const recoverableAccessFixture = readFileSync(
  resolve(repositoryRoot, 'supabase/tests/recoverable_show_access_codes_test.sql'),
  'utf8'
);
const subscriptionEntitlementFixture = readFileSync(
  resolve(repositoryRoot, 'supabase/tests/subscription_entitlement_grants_test.sql'),
  'utf8'
);
// Deliberately a second copy of the runner's TEST_FILES list rather than an import
// of it: the assertion below is what stops a launch-critical test being quietly
// dropped from the harness. Registering a test means editing BOTH this list and
// scripts/qa/run-behavioral-sql-tests.sh.
//
// Keep both EXHAUSTIVE over supabase/tests/ — that agreement check cannot catch a
// file added to neither list, so the directory-coverage test below does.
const launchCriticalSqlTests = [
  'myk9_939_nullable_entry_ownership_test.sql',
  'myk9_3045_entry_draw_test.sql',
  'myk9_3064_club_waivers_test.sql',
  'myk9_3832_entry_agreement_acceptances_test.sql',
  'myk9_3918_entry_dog_reach_test.sql',
  'myk9_3069_club_follows_test.sql',
  'myk9_3045_entry_draw_intake_test.sql',
  'myk9_3045_enforce_draw_admission_test.sql',
  'myk9_3072_draw_cart_recovery_test.sql',
  'myk9_3073_waitlist_cap_bypass_test.sql',
  'myk9_3072_mailed_draw_entries_test.sql',
  'myk9_3406_mail_in_offer_fee_test.sql',
  'myk9_3412_undo_entry_draw_test.sql',
  'myk9_3091_draw_period_end_test.sql',
  'myk9_3070_draw_window_minimum_test.sql',
  'myk9_3128_club_venue_profiles_test.sql',
  'myk9_3095_exhibitor_show_notes_test.sql',
  'admin_soft_deleted_show_visibility_test.sql',
  'anonymous_session_read_scope_test.sql',
  'askq_quota_reservation_test.sql',
  'registry_deadline_reminders_claim_test.sql',
  'support_ticket_question_tag_guard_test.sql',
  'class_hide_count_gating_test.sql',
  'class_status_auto_derivation_test.sql',
  'myk9_3733_unpaid_offer_not_expected_test.sql',
  'myk9_3747_spot_holding_rule_test.sql',
  'myk9_3803_mail_in_spot_test.sql',
  'myk9_3748_waitlisted_not_expected_test.sql',
  'class_actual_times_from_scoring_test.sql',
  'myk9_3858_late_class_start_push_test.sql',
  'class_lifecycle_absent_parity_test.sql',
  'checkout_confirmation_on_insert_test.sql',
  'club_access_request_approval_test.sql',
  'request_new_club_test.sql',
  'entry_requires_dog_registration_test.sql',
  'emergency_packet_handler_identity_test.sql',
  'club_secretary_grant_test.sql',
  'myk9_2286_premium_generations_asca_test.sql',
  'club_show_managers_visibility_test.sql',
  'myk9_2209_club_admin_grant_revoke_test.sql',
  'myk9_2208_show_club_admin_contacts_test.sql',
  'myk9_2217_club_admin_contacts_test.sql',
  'club_officials_visibility_test.sql',
  'club_delete_restrict_test.sql',
  'stripe_ledger_fks_restrict_test.sql',
  'create_show_with_children_tenant_isolation_test.sql',
  'create_show_with_children_trial_timezone_test.sql',
  'account_today_entries_show_timezone_test.sql',
  'myk9_3915_training_search_details_test.sql',
  'myk9_3916_own_nq_reason_test.sql',
  'create_show_with_children_junior_fee_test.sql',
  'show_officials_label_not_permission_test.sql',
  'myk9_3226_rls_advisor_cleanup_test.sql',
  'myk9_2065_official_premium_mailing_address_test.sql',
  'myk9_2204_show_officials_phone_test.sql',
  'show_announcements_scope_test.sql',
  'show_message_tenant_isolation_test.sql',
  'message_sender_names_test.sql',
  'show_organization_immutability_test.sql',
  'entries_insert_show_scope_test.sql',
  'myk9_1886_show_club_admin_one_rule_test.sql',
  'enrollments_select_club_scope_test.sql',
  'myk9_1601_entry_form_notes_test.sql',
  'myk9_1634_enrollment_total_derived_test.sql',
  'myk9_1634_submission_status_test.sql',
  'myk9_1637_card_money_received_test.sql',
  'myk9_1961_refunded_fee_not_owed_test.sql',
  'myk9_2710_financial_report_forms_test.sql',
  'myk9_1966_desk_addon_onto_held_money_test.sql',
  'myk9_2520_desk_payment_refusal_test.sql',
  'myk9_1930_late_entry_gets_form_test.sql',
  'myk9_2481_record_entry_form_payment_test.sql',
  'show_publish_gate_trigger_test.sql',
  'club_authorization_gate_test.sql',
  'myk9_979_online_entries_switch_test.sql',
  'myk9_2163_publish_needs_payouts_test.sql',
  'myk9_2197_show_publish_blockers_test.sql',
  'myk9_2192_show_card_entries_paused_test.sql',
  'myk9_2199_club_first_show_published_test.sql',
  'myk9_2418_email_content_authz_soft_delete_test.sql',
  'myk9_2524_admin_club_readiness_test.sql',
  'myk9_2054_own_premium_unpublish_test.sql',
  'myk9_909_club_creator_select_test.sql',
  'myk9_952_demo_clubs_listing_test.sql',
  'club_routed_role_requests_test.sql',
  'club_membership_requests_test.sql',
  'myk9_727_role_request_review_lock_test.sql',
  'myk9_681_access_request_email_jobs_test.sql',
  'myk9_737_class_results_push_test.sql',
  'myk9_781_platform_settings_singleton_test.sql',
  'myk9_824_submit_entries_handler_owner_fallback_test.sql',
  'club_members_own_row_test.sql',
  'myk9_2045_club_officers_typed_name_test.sql',
  'myk9_2064_event_committee_test.sql',
  'myk9_2650_replace_show_committee_test.sql',
  'myk9_2067_show_judges_city_test.sql',
  'myk9_3030_get_shows_judges_set_based_test.sql',
  'entries_manager_policy_hashable_test.sql',
  'myk9_1008_show_requires_club_test.sql',
  'cross_club_policy_authorization_test.sql',
  'anon_tv_entry_soft_delete_test.sql',
  'move_up_supersession_test.sql',
  'myk9_3159_move_up_refuses_full_class_test.sql',
  'myk9_639_payment_link_order_owner_read_test.sql',
  'judge_assignment_private_read_test.sql',
  'myk9_2577_judge_assignments_select_hoist_test.sql',
  'myk9_2905_armbands_select_hoist_test.sql',
  'myk9_2908_waitlist_select_hoist_test.sql',
  'myk9_2916_classes_select_hoist_test.sql',
  'myk9_3337_trials_select_hoist_test.sql',
  'myk9_1540_nationals_leaderboard_inputs_test.sql',
  'judge_assignment_touches_class_test.sql',
  'myk9_1300_armbands_updated_at_test.sql',
  'myk9_2040_reacceptance_new_confirmation_test.sql',
  'myk9_819_passcode_draft_visibility_test.sql',
  'myk9_833_judge_draft_show_visibility_test.sql',
  'myk9_841_staff_on_behalf_entries_accepted_test.sql',
  'myk9_878_price_entry_fee_test.sql',
  'myk9_878_submit_entries_junior_fee_test.sql',
  'myk9_879_junior_declaration_test.sql',
  'myk9_854_dogs_select_show_scoped_secretary_test.sql',
  'myk9_3411_directory_after_club_approval_test.sql',
  'myk9_3855_hide_test_accounts_test.sql',
  'myk9_3550_people_directory_stamp_test.sql',
  'myk9_3435_unapproved_club_powers_test.sql',
  'myk9_3435_no_club_helper_catalog_test.sql',
  'myk9_3489_unapproved_club_person_links_test.sql',
  'myk9_3438_judge_assignment_same_show_test.sql',
  'myk9_3441_show_club_fixed_after_money_test.sql',
  'myk9_3535_entry_show_fixed_test.sql',
  'myk9_3480_live_person_results_context_test.sql',
  'myk9_3434_entrants_read_hidden_shows_test.sql',
  'myk9_3724_deleted_show_requests_test.sql',
  'myk9_3436_account_only_writes_test.sql',
  'myk9_3449_exhibitor_profile_insert_guard_test.sql',
  'myk9_3468_retired_signup_test.sql',
  'dogs_update_secretary_created_dogs_test.sql',
  'people_update_secretary_created_people_test.sql',
  'myk9_3437_account_holder_record_test.sql',
  'myk9_3779_unproven_sign_in_edit_test.sql',
  'myk9_3442_show_presence_channel_test.sql',
  'office_admin_rls_test.sql',
  'one_registry_per_show_test.sql',
  'entry_status_history_rls_test.sql',
  'entry_views_soft_delete_test.sql',
  'image_storage_upsert_rls_test.sql',
  'myk9_694_premium_published_rls_test.sql',
  'myk9_2216_premium_snapshot_org_test.sql',
  'myk9_114_entry_access_context_test.sql',
  'myk9_126_class_result_visibility_parity_test.sql',
  'myk9_169_role_boundaries_test.sql',
  'myk9_469_public_select_row_scope_test.sql',
  'myk9_470_scoped_role_predicates_test.sql',
  'myk9_472_view_write_grants_test.sql',
  'myk9_474_public_judge_names_test.sql',
  'myk9_691_update_show_style_test.sql',
  'myk9_740_ringside_replay_idempotent_test.sql',
  'myk9_1754_entry_score_audit_test.sql',
  'myk9_1759_score_audit_trigger_test.sql',
  'myk9_1086_ringside_update_class_test.sql',
  'myk9_1098_ringside_update_class_area_times_test.sql',
  'myk9_1513_class_ring_phase_test.sql',
  'myk9_1945_show_close_reopen_storage_test.sql',
  'myk9_1945_show_close_notes_test.sql',
  'myk9_1625_ringside_class_num_areas_test.sql',
  'myk9_3682_asca_class_rules_test.sql',
  'myk9_3692_asca_area_time_total_test.sql',
  'myk9_3695_asca_unstarted_class_times_test.sql',
  'myk9_3715_scent_class_rules_test.sql',
  'myk9_677_show_payments_ledger_test.sql',
  'myk9_677_submit_entries_payment_test.sql',
  'myk9_3140_group_payment_note_test.sql',
  'myk9_773_inherited_refund_follows_payment_test.sql',
  'myk9_773_online_paid_server_cascade_test.sql',
  'judge_qualification_rpc_authorization_test.sql',
  'judge_qualification_suspension_preserved_test.sql',
  'notification_preferences_sms_rls_test.sql',
  'myk9_3444_sms_opt_in_code_test.sql',
  'paperwork_prints_rls_test.sql',
  'placement_soft_delete_ranking_test.sql',
  'pre_rule_table_grants_test.sql',
  'pull_refund_decision_rls_test.sql',
  'rbac_access_lookup_authorization_test.sql',
  'recoverable_show_access_codes_test.sql',
  'ringside_containment_test.sql',
  'self_checkin_entry_test.sql',
  'myk9_1396_check_in_before_pull_trigger_test.sql',
  'submit_entries_started_class_test.sql',
  'submit_entries_day_of_show_flag_test.sql',
  'entry_window_times_test.sql',
  'myk9_3065_day_of_entries_test.sql',
  'myk9_3282_move_show_trial_days_test.sql',
  'myk9_3098_early_discount_price_test.sql',
  'myk9_2685_one_waitlist_path_test.sql',
  'myk9_3059_waitlist_limit_and_close_test.sql',
  'myk9_3355_show_total_entry_limit_test.sql',
  'myk9_3672_trial_entry_limit_test.sql',
  'myk9_3755_fill_class_rule_fields_test.sql',
  'myk9_3368_public_show_fullness_test.sql',
  'myk9_3077_manager_waitlist_state_test.sql',
  'sign_in_email_invariant_test.sql',
  'myk9_710_people_identity_guard_test.sql',
  'myk9_3754_signup_keeps_person_details_test.sql',
  'myk9_3770_password_after_confirm_test.sql',
  'myk9_711_712_status_and_signup_grants_test.sql',
  'myk9_660_667_manager_reads_catalog_writes_test.sql',
  'myk9_664_people_private_test.sql',
  'myk9_705_656_class_entry_availability_test.sql',
  'myk9_753_class_judge_day_availability_test.sql',
  'subscription_entitlement_grants_test.sql',
  'support_triage_atomic_send_test.sql',
  'support_ticket_creation_atomicity_test.sql',
  'support_private_notes_test.sql',
  'soft_delete_dog_cascade_test.sql',
  'force_delete_dog_test.sql',
  'myk9_607_608_dog_delete_audit_restore_test.sql',
  'crud_standard_soft_delete_restore_test.sql',
  'crud_standard_delete_preview_test.sql',
  'myk9_921_show_managed_person_deleted_by_test.sql',
  'myk9_934_person_delete_self_or_admin_test.sql',
  'myk9_946_create_dog_ownership_test.sql',
  'myk9_876_874_refund_request_claims_test.sql',
  'myk9_981_closed_refund_request_releases_cart_test.sql',
  'myk9_968_payment_link_offer_resolves_atomically_test.sql',
  'myk9_1003_waitlist_auto_offer_test.sql',
  'myk9_1460_timezone_names_snapshot_test.sql',
  'myk9_1388_club_delete_deactivates_club_roles_test.sql',
  'myk9_1000_count_live_waitlist_entries_test.sql',
  'myk9_2080_count_paperwork_prints_test.sql',
  'myk9_1001_waitlist_offer_withdrawn_test.sql',
  'myk9_3746_close_waitlist_offer_test.sql',
  'myk9_1002_waitlist_offer_message_deadline_test.sql',
  'myk9_1988_waitlist_offer_refills_spot_test.sql',
  'myk9_997_platform_income_club_funded_refunds_test.sql',
  'myk9_941_dog_registrations_co_owner_writes_test.sql',
  'myk9_923_entries_refuse_deleted_parent_test.sql',
  'myk9_1596_admin_delete_override_test.sql',
  'myk9_3114_show_delete_money_guard_test.sql',
  'myk9_1753_flagged_pull_test.sql',
  'myk9_1757_pull_source_test.sql',
  'myk9_3567_left_before_acceptance_test.sql',
  'myk9_3828_dog_alert_behavior_test.sql',
  'myk9_1911_self_checkin_expected_status_test.sql',
  'myk9_980_move_up_pending_and_reentry_test.sql',
  'myk9_3749_dead_entries_allow_reentry_test.sql',
  'myk9_3795_entered_dog_no_waitlist_test.sql',
  'myk9_1265_change_class_check_in_test.sql',
  'myk9_964_replayable_cart_fulfillment_test.sql',
  'myk9_2672_online_entry_handler_name_test.sql',
  'myk9_2753_waitlist_handler_name_test.sql',
  'myk9_2632_show_operator_rule_test.sql',
  'myk9_2789_refuse_unrecordable_desk_money_test.sql',
  'myk9_2790_free_entry_waived_test.sql',
  'myk9_1012_hold_spots_at_pay_test.sql',
  'myk9_1020_judge_day_in_ring_test.sql',
  'myk9_1005_manager_judge_day_capacity_test.sql',
  'myk9_1018_capacity_override_server_marker_test.sql',
  'myk9_1019_show_wide_allow_waitlist_test.sql',
  'myk9_1030_judge_sign_off_test.sql',
  'myk9_1045_results_verified_test.sql',
  'myk9_1059_creation_attribution_test.sql',
  'myk9_1117_registration_date_test.sql',
  'myk9_1151_merge_sibling_registrations_test.sql',
  'myk9_1071_registration_people_versions_test.sql',
  'myk9_963_unfulfilled_charge_refund_test.sql',
  'myk9_969_results_privacy_test.sql',
  'myk9_1369_entry_results_changed_since_test.sql',
  'myk9_1476_caller_access_epoch_test.sql',
  'myk9_1521_changed_since_caller_access_test.sql',
  'myk9_1517_show_dogs_limited_view_test.sql',
  'myk9_822_blocking_entries_rpc_test.sql',
  'myk9_3261_owned_dog_ids_rpc_test.sql',
  'myk9_970_role_onboarding_test.sql',
  'show_email_delivery_history_test.sql',
  'myk9_1977_judge_record_delivery_history_test.sql',
  'user_roles_show_manager_read_test.sql',
  'myk9_3650_task_board_test.sql',
  'myk9_3671_entered_dog_leaves_waitlist_test.sql',
  'myk9_3667_desk_waitlist_owner_link_test.sql',
  'myk9_3684_asca_runs_without_a_number_test.sql',
  'myk9_3686_asca_level_c_one_level_test.sql',
  'myk9_3826_ukc_class_mix_test.sql',
  'myk9_1514_trials_auto_complete_stale_classes_test.sql',
  'myk9_1701_claim_push_subscription_test.sql',
  'withdraw_own_entry_test.sql',
  'myk9_2932_query_speed_snapshots_test.sql',
  'myk9_3023_peak_simultaneous_users_test.sql',
  'myk9_3351_presence_day_test.sql',
  'myk9_3351_signed_out_devices_test.sql',
  'myk9_2953_calendar_feed_token_authorization_test.sql',
  'myk9_2953_admin_only_rpc_authorization_test.sql',
  'myk9_2953_remaining_function_role_matrix_test.sql',
  'myk9_2957_internal_function_grants_test.sql',
  'myk9_2955_private_table_exposure_test.sql',
  'myk9_3439_passcode_sign_in_limits_test.sql',
  'myk9_3917_passcode_site_wide_brake_test.sql',
  'withdraw_or_pull_own_entry_test.sql',
  'myk9_1929_class_change_request_test.sql',
  'myk9_2122_undo_class_change_keeps_request_test.sql',
  'myk9_2571_quote_class_change_fees_test.sql',
  'myk9_2349_reverse_move_up_area5_element_guard_test.sql',
  'myk9_778_no_owner_withdraw_after_show_completed_test.sql',
  'myk9_2553_completed_show_staff_writes_test.sql',
  'myk9_719_scratch_requested_retired_test.sql',
  'update_own_entry_jump_height_test.sql',
  'myk9_995_my_entry_queue_places_test.sql',
  'myk9_3260_entry_results_inline_parity_test.sql',
  'myk9_3264_entry_results_delta_test.sql',
  'myk9_3336_per_row_sql_parity_test.sql',
  'myk9_2631_run_order_sql_readers_test.sql',
  'myk9_2770_withdrawn_result_settles_test.sql',
  'myk9_1969_place_in_line_claim_state_test.sql',
  'myk9_3080_class_progress_test.sql',
  'myk9_1963_entry_receipt_marker_test.sql',
  'myk9_2088_confirmation_claim_lease_test.sql',
  'myk9_2341_server_only_column_guards_test.sql',
  'myk9_1048_submit_entries_next_run_order_test.sql',
  'myk9_1010_owner_address_required_test.sql',
  'myk9_1010_fill_entry_owner_address_test.sql',
  'update_entry_handler_for_entry_management_test.sql',
  'seed_demo_paid_stray_guard_test.sql',
  'seed_demo_paid_stray_guard_scopes_test.sql',
  'seed_demo_cascade_children_test.sql',
  'myk9_731_restore_show_day_fixture_test.sql',
  'myk9_731_restore_show_day_fixture_containment_test.sql',
  'myk9_1162_registry_identity_taken_test.sql',
  'myk9_1162_held_entries_packet_test.sql',
  'myk9_2389_packet_input_entry_statuses_test.sql',
  'myk9_1162_held_entries_ringside_test.sql',
  'myk9_2977_ringside_show_id_fallback_test.sql',
  'myk9_1162_lifecycle_registration_number_needed_test.sql',
  'myk9_1212_claim_registration_number_needed_job_test.sql',
  'myk9_1208_step_up_reauth_test.sql',
  'myk9_1235_club_registry_numbers_test.sql',
  'myk9_1254_lifecycle_jobs_column_acl_test.sql',
  'myk9_2076_results_available_email_test.sql',
  'myk9_2124_show_changed_email_jobs_test.sql',
  'myk9_2125_judge_changed_email_jobs_test.sql',
  'myk9_2126_entry_changed_email_jobs_test.sql',
  'myk9_2127_show_cancelled_email_jobs_test.sql',
  'myk9_2161_substitute_judge_emails_test.sql',
  'myk9_2347_email_job_lease_guard_test.sql',
  'myk9_3209_email_work_waiting_test.sql',
  'myk9_3210_cron_start_offsets_test.sql',
  'myk9_2160_show_changed_pending_payment_test.sql',
  'myk9_2490_show_changed_location_test.sql',
  'myk9_2170_payout_brake_test.sql',
  'myk9_2195_payout_paid_destination_test.sql',
  'myk9_2182_payout_approval_reminders_test.sql',
  'myk9_1959_first_payout_hold_test.sql',
  'myk9_2402_operator_page_channel_test.sql',
  'myk9_2402_operator_page_lease_test.sql',
  'myk9_3816_operator_alert_email_test.sql',
  'myk9_2402_report_show_day_problem_test.sql',
  'myk9_2847_payout_waiting_page_test.sql',
  'myk9_2017_refused_scores_test.sql',
  'myk9_1948_show_activity_timeline_test.sql',
  'myk9_2454_club_show_payout_figures_test.sql',
  'myk9_2539_site_admin_club_reconciliation_test.sql',
  'myk9_2131_show_dates_from_trials_test.sql',
  'myk9_2099_refund_decision_removed_absent_test.sql',
  'myk9_2001_pull_out_money_emails_test.sql',
  'myk9_2249_refund_denied_email_test.sql',
  'myk9_2736_desk_no_refund_test.sql',
  'myk9_2806_desk_refund_one_class_test.sql',
  'myk9_3759_part_paid_refund_keeps_debt_test.sql',
  'myk9_3772_refund_retry_key_test.sql',
  'myk9_3780_card_page_reservations_test.sql',
  'myk9_2120_class_time_limit_set_at_test.sql',
  'myk9_2378_no_duplicate_classes_in_trial_test.sql',
  'myk9_2608_missing_expiry_notice_test.sql',
  'myk9_1310_approval_authorizes_club_test.sql',
  'myk9_1315_club_awaiting_authorization_notice_test.sql',
  'myk9_1395_club_awaiting_authorization_rate_limit_test.sql',
  'myk9_1309_seed_fixture_functions_test.sql',
  'myk9_1311_show_entry_counts_test.sql',
  'myk9_1409_role_permission_rpcs_test.sql',
  'myk9_1407_comp_keeps_paid_status_test.sql',
  'myk9_1327_set_class_judge_test.sql',
  'myk9_1327_one_judge_per_class_test.sql',
  'myk9_1472_hard_delete_show_money_guards_test.sql',
  'myk9_1588_hard_delete_show_reauth_test.sql',
  'myk9_1473_coin_flip_tie_order_test.sql',
  'myk9_1563_merge_user_preferences_test.sql',
  'myk9_1863_cancelled_class_writes_test.sql',
  'myk9_3356_cancelled_shows_public_test.sql',
  'myk9_1950_per_judge_passcodes_test.sql',
  'myk9_2005_qualified_time_test.sql',
  'myk9_3130_placement_rule_parity_test.sql',
  'myk9_1975_junior_fee_limit_test.sql',
  'myk9_1931_class_fee_wins_test.sql',
  'myk9_2455_heal_cart_fees_test.sql',
  'myk9_2340_cart_totals_from_items_test.sql',
  'myk9_2541_stripe_fee_backfill_test.sql',
  'myk9_2559_person_sign_in_status_test.sql',
  'myk9_1957_stripe_nightly_reconcile_test.sql',
  'myk9_2432_result_submission_withdraw_test.sql',
  'myk9_2497_duplicate_subscription_refund_test.sql',
  'golden_replay_trial_27835_test.sql',
  'myk9_2291_club_template_asca_facts_test.sql',
  'myk9_2292_judge_affiliation_test.sql',
  'myk9_2294_set_judge_affiliation_test.sql',
  'myk9_2604_admin_user_list_grant_expiry_test.sql',
  'myk9_2633_send_functions_show_rule_test.sql',
  'myk9_2598_premium_included_switch_test.sql',
  'myk9_2598_premium_included_on_test.sql',
  'myk9_2786_entry_is_finished_test.sql',
  'myk9_2333_volunteer_rows_same_show_test.sql',
  'myk9_2331_volunteer_self_offer_test.sql',
  'myk9_2845_payout_run_record_test.sql',
  'myk9_2846_waitlisted_entry_status_test.sql',
  'myk9_2883_person_merge_schema_test.sql',
  'myk9_2884_person_merge_preview_test.sql',
  'myk9_2885_person_merge_run_test.sql',
  'myk9_2886_person_merge_undo_test.sql',
  'myk9_2887_person_merge_late_writes_test.sql',
  'myk9_2899_submit_entries_merged_handler_test.sql',
  'myk9_3017_replication_changes_since_test.sql',
  'myk9_3244_replication_class_bundle_test.sql',
  'myk9_3341_entry_trigger_guards_test.sql',
  'schema_security_invariants_test.sql',
];

// Runs `command` with a stand-in psql first on PATH that logs its arguments,
// so a test sees which URL (if any) would have reached a real database.
function runWithFakePsql([command, ...args]: [string, ...string[]], databaseUrl: string) {
  const scratch = mkdtempSync(join(tmpdir(), 'myk9-behavioral-sql-'));
  const fakePsql = join(scratch, 'psql');
  const invocationLog = join(scratch, 'psql.log');

  try {
    writeFileSync(
      fakePsql,
      ['#!/usr/bin/env bash', `printf '%s\\n' "$*" >>"$MYK9_FAKE_PSQL_LOG"`, ''].join('\n'),
      'utf8'
    );
    chmodSync(fakePsql, 0o755);

    const result = spawnSync(command, args, {
      cwd: repositoryRoot,
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${scratch}:${process.env.PATH ?? ''}`,
        MYK9_BEHAVIORAL_SQL_DATABASE_URL: databaseUrl,
        // The two-session hard-delete harness needs a real database.
        MYK9_SKIP_HARD_DELETE_CONCURRENCY: '1',
        MYK9_FAKE_PSQL_LOG: invocationLog,
      },
    });
    const log = existsSync(invocationLog) ? readFileSync(invocationLog, 'utf8').trim() : '';
    return { result, psqlCalls: log ? log.split('\n') : [] };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

describe('behavioral SQL test harness', () => {
  it('seeds pull/refund people before auth users so the signup trigger adopts them', () => {
    const peopleInsert = pullRefundFixture.indexOf('INSERT INTO public.people');
    const authInsert = pullRefundFixture.indexOf('INSERT INTO auth.users');

    expect(peopleInsert).toBeGreaterThan(-1);
    expect(peopleInsert).toBeLessThan(authInsert);
    expect(pullRefundFixture.slice(peopleInsert, authInsert)).toContain('auth_user_id');
    expect(pullRefundFixture.slice(peopleInsert, authInsert)).toContain('NULL');
    expect(pullRefundFixture).toContain(
      'INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id)'
    );

    const paidEntryInsert = pullRefundFixture.indexOf('INSERT INTO public.entries');
    const paymentServiceGrant = pullRefundFixture.indexOf(
      'GRANT INSERT ON public.entries TO service_role'
    );
    const paymentServiceRole = pullRefundFixture.lastIndexOf(
      'SET LOCAL ROLE service_role',
      paidEntryInsert
    );
    const paymentServiceReset = pullRefundFixture.indexOf('RESET ROLE', paidEntryInsert);
    const userRoleInsert = pullRefundFixture.indexOf('INSERT INTO public.user_roles');

    expect(paymentServiceRole).toBeGreaterThan(authInsert);
    expect(paymentServiceGrant).toBeGreaterThan(authInsert);
    expect(paymentServiceGrant).toBeLessThan(paymentServiceRole);
    expect(paymentServiceReset).toBeGreaterThan(paidEntryInsert);
    expect(paymentServiceReset).toBeLessThan(userRoleInsert);
    expect(pullRefundFixture).toContain('GRANT SELECT ON public.people TO authenticated');
    expect(pullRefundFixture).toContain('GRANT SELECT ON public.dogs TO authenticated');
    expect(pullRefundFixture).toContain(
      'GRANT UPDATE (refund_decision) ON public.entries TO authenticated'
    );
    // Club-scoped since the label/permission split: a show-scoped row is
    // paperwork and grants nothing, so the fixture must appoint at the club or
    // the secretary it sets up cannot reach the show the test then exercises.
    expect(pullRefundFixture).toContain(
      'INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)'
    );
    expect(pullRefundFixture).toContain(
      "IF SQLERRM <> 'refund decisions are written only through set_entry_refund_decision'"
    );
  });

  it('registers every SQL file that lives in supabase/tests', () => {
    // The two-list agreement check below catches a test being REMOVED from the
    // harness. It cannot catch one that was never added, because a file absent
    // from both lists keeps them equal. Four tests stayed dormant that way
    // (MYK9-130); this reads the directory so the omission fails loudly.
    const onDisk = readdirSync(resolve(repositoryRoot, 'supabase/tests'))
      .filter(entry => entry.endsWith('.sql'))
      .sort();

    expect(onDisk).toEqual([...launchCriticalSqlTests].sort());
  });

  it('executes every launch-critical behavioral SQL file through psql', () => {
    const { result, psqlCalls } = runWithFakePsql(
      ['bash', runner],
      'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
    );

    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);

    const invokedFiles = psqlCalls.map(line => basename(line.match(/ -f (.+)$/)?.[1] ?? '')).sort();

    expect(invokedFiles).toEqual([...launchCriticalSqlTests].sort());
  });

  it('runs only the named registered files when given arguments (MYK9-1659)', () => {
    const { result, psqlCalls } = runWithFakePsql(
      [
        'bash',
        runner,
        'placement_soft_delete_ranking_test.sql',
        'supabase/tests/myk9_1473_coin_flip_tie_order_test.sql',
      ],
      'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
    );

    expect(result.status).toBe(0);
    expect(psqlCalls.map(line => basename(line.match(/ -f (.+)$/)?.[1] ?? ''))).toEqual([
      'placement_soft_delete_ranking_test.sql',
      'myk9_1473_coin_flip_tie_order_test.sql',
    ]);
    expect(result.stdout).toContain('BEHAVIORAL SQL TESTS PASSED (2 files)');
    // The two-session harness is full-suite only, and says so.
    expect(result.stdout).toContain(
      'SKIP: hard-delete concurrency harness (named test files only)'
    );
    expect(result.stdout).toContain(
      'SKIP: cart-totals concurrency harness (named test files only)'
    );
    expect(result.stdout).toContain('SKIP: refund-key concurrency harness (named test files only)');
  });

  it.each([
    'not_registered_test.sql',
    '../../etc/passwd',
    'other/dir/placement_soft_delete_ranking_test.sql',
  ])('refuses to run %s and never reaches psql', arg => {
    const { result, psqlCalls } = runWithFakePsql(
      ['bash', runner, arg],
      'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
    );

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('is not a registered behavioral SQL test');
    expect(psqlCalls).toEqual([]);
  });

  it('uses the current shows schema in the recoverable access-code fixture', () => {
    expect(recoverableAccessFixture).toContain(
      'id, name, organization, start_date, end_date, club_id, status'
    );
    expect(recoverableAccessFixture).not.toContain('id, name, type, organization');
    expect(recoverableAccessFixture).toContain(
      'insert into public.classes (id, trial_id, name, status)'
    );
    expect(recoverableAccessFixture).not.toContain(
      'insert into public.classes (id, trial_id, show_id, name, status)'
    );
    expect(recoverableAccessFixture).toContain("'Container Novice',\n  'upcoming'");
    expect(recoverableAccessFixture).not.toContain("'no-status'");
  });

  it('grants the payment role only the subscription fixture access it needs', () => {
    expect(subscriptionEntitlementFixture).toContain(
      'GRANT SELECT (person_id) ON public.exhibitor_profiles TO service_role'
    );
    expect(subscriptionEntitlementFixture).toContain(
      'GRANT UPDATE (subscription_tier, subscription_expires_at) ON public.exhibitor_profiles TO service_role'
    );
    expect(subscriptionEntitlementFixture).toContain(
      'GRANT SELECT, INSERT, DELETE ON public.vaccinations TO authenticated'
    );
    expect(subscriptionEntitlementFixture).toContain(
      'GRANT INSERT ON public.pedigree_ancestors TO authenticated'
    );
    expect(subscriptionEntitlementFixture).toContain(
      'GRANT SELECT ON public.dogs TO authenticated'
    );
    expect(subscriptionEntitlementFixture).toContain(
      'GRANT SELECT ON public.stripe_customers TO authenticated'
    );
    expect(subscriptionEntitlementFixture).toContain(
      `IF SQLERRM <> 'new row violates row-level security policy for table "vaccinations"'`
    );
    expect(subscriptionEntitlementFixture).toContain(
      `IF SQLERRM <> 'new row violates row-level security policy for table "pedigree_ancestors"'`
    );
    expect(subscriptionEntitlementFixture).not.toContain(
      'FAIL no backfilled founding grants remain'
    );
    expect(subscriptionEntitlementFixture).toContain(
      'PASS clean schema has no legacy early-adopter rows and the legacy column is absent'
    );
  });

  // Known answers for the loopback guard. Any loopback port is accepted so two
  // worktrees can each run `pnpm qa:sql-local`; every other host, and any libpq
  // query option that could redirect a loopback-looking URL, is refused.
  const mutationProof = resolve(repositoryRoot, 'scripts/qa/class-absent-mutation.ts');
  const refusedUrls: [label: string, databaseUrl: string][] = [
    ['remote authority', 'postgresql://postgres:secret@database.example.com:5432/postgres'],
    ['non-loopback host', 'postgresql://postgres:postgres@10.0.0.5:54322/postgres'],
    [
      'loopback-prefixed hostname',
      'postgresql://postgres:postgres@127.0.0.1.example.com:54322/postgres',
    ],
    [
      'libpq hostaddr override',
      'postgresql://postgres:postgres@127.0.0.1:54322/postgres?hostaddr=192.0.2.1',
    ],
    [
      'libpq host override',
      'postgresql://postgres:postgres@localhost:55322/postgres?host=192.0.2.1',
    ],
    ['port 0', 'postgresql://postgres:postgres@127.0.0.1:0/postgres'],
    ['out-of-range port', 'postgresql://postgres:postgres@127.0.0.1:70000/postgres'],
    ['missing port', 'postgresql://postgres:postgres@127.0.0.1/postgres'],
  ];
  const acceptedUrls: [label: string, databaseUrl: string][] = [
    ['the config.toml port', 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'],
    ['another loopback port', 'postgresql://postgres:postgres@127.0.0.1:55322/postgres'],
    ['localhost on another port', 'postgresql://postgres:postgres@localhost:56123/postgres'],
  ];

  it.each(refusedUrls)('rejects a %s database URL before invoking psql', (_label, databaseUrl) => {
    const { result, psqlCalls } = runWithFakePsql(['bash', runner], databaseUrl);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('local loopback database URL');
    expect(psqlCalls).toEqual([]);
  });

  it.each(acceptedUrls)('runs every file against a URL on %s', (_label, databaseUrl) => {
    const { result, psqlCalls } = runWithFakePsql(['bash', runner], databaseUrl);

    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(psqlCalls).toHaveLength(launchCriticalSqlTests.length);
    for (const call of psqlCalls) expect(call.startsWith(`${databaseUrl} -X `)).toBe(true);
  });

  it.each(refusedUrls)('mutation proof rejects a %s database URL', (_label, databaseUrl) => {
    const { result, psqlCalls } = runWithFakePsql(
      ['node', '--experimental-strip-types', mutationProof],
      databaseUrl
    );

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('requires a disposable loopback SQL URL');
    expect(psqlCalls).toEqual([]);
  });

  it('mutation proof reaches psql on another loopback port', () => {
    const databaseUrl = 'postgresql://postgres:postgres@127.0.0.1:55322/postgres';
    const { result, psqlCalls } = runWithFakePsql(
      ['node', '--experimental-strip-types', mutationProof],
      databaseUrl
    );

    // The silent fake psql makes the proof inconclusive, which is the point:
    // the guard let it through to psql against the requested port.
    expect(result.stderr).not.toContain('requires a disposable loopback SQL URL');
    expect(psqlCalls[0]?.startsWith(`${databaseUrl} -X `)).toBe(true);
  });

  it('starts a clean migrated local Supabase target in CI and always stops it', () => {
    expect(workflow).toMatch(/supabase\/setup-cli@v\d+/);
    expect(workflow).toContain('supabase start --exclude');
    expect(workflow).toContain('supabase db reset --no-seed');
    expect(workflow).toContain('bash scripts/qa/run-behavioral-sql-tests.sh');
    expect(workflow).toContain('supabase stop --no-backup');
  });
});
