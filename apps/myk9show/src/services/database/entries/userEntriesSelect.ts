/**
 * Select shape for the account-level own-entry read.
 *
 * `registration_confirmation_number` and `moved_from_entry_id` are optional
 * because deployments can briefly run the app against a database that has not
 * received their migrations yet. `withdrawal_reason_code` is not: its migration
 * (20260918041700) is applied, and its compat arm was retired (MYK9-654).
 */
const USER_ENTRIES_SELECT_BASE = `
      id,
      dog_id,
      show_id,
      class_id,
      trial_id,
      handler,
      handler_id,
      payment_status,
      payment_method,
      entry_status,
      check_in_status,
      entry_fee,
      armband,
      run_order,
      jump_height,
      special_requests,
      is_scored,
      result_status,
      search_time_seconds,
      total_faults,
      final_placement,
      class_results_released_at,
      dog_image_url,
      deleted_at,
      refund_amount,
      card_paid,
      refunded_at,
      submitted_at,
      created_at,
      updated_at,
      withdrawal_reason_code,
      registration_id,
      registration:registration_id (
        id,
        confirmation_number,
        payment_status,
        payment_reference,
        handler_id,
        total_amount,
        paid_amount,
        refund_amount,
        card_covered_cents
      ),
      dog:dog_id (
        id,
        name,
        call_name,
        breed,
        owner_id,
        co_owner_id
      ),
      show:show_id (
        id,
        name,
        deleted_at,
        status,
        start_date,
        end_date,
        entry_close_date,
        entry_close_time,
        allow_class_changes_after_close,
        allow_same_day_move_ups,
        venue_name,
        location,
        city,
        state,
        trials:trials (
          id,
          date,
          timezone
        )
      ),
      class:class_id (
        id,
        name,
        class_number,
        start_time,
        ring,
        scored_count,
        judge_signed_off_at,
        trial:trial_id (
          id,
          name,
          trial_type,
          date,
          trial_number,
          timezone
        )
      ),
      trial:trial_id (
        id,
        name,
        trial_type,
        date,
        trial_number,
        timezone
      )
    `;

/** The current schema's complete select, retained for column-list consumers. */
export const USER_ENTRIES_SELECT = `${USER_ENTRIES_SELECT_BASE},
      registration_confirmation_number,
      moved_from_entry_id`;

/**
 * Add the migration-backed view columns that are known to exist on the server.
 * Each optional column is dropped independently when its migration is absent,
 * because a missing PostgREST column rejects the whole select.
 */
export function buildUserEntriesSelect(options: {
  includeRegistrationConfirmationNumber: boolean;
  includeMoveUpLink?: boolean;
}): string {
  const baseSelect =
    options.includeMoveUpLink === false
      ? USER_ENTRIES_SELECT_BASE
      : `${USER_ENTRIES_SELECT_BASE},\n      moved_from_entry_id`;
  const optional = [
    options.includeRegistrationConfirmationNumber ? 'registration_confirmation_number' : null,
    options.includeMoveUpLink ? 'moved_from_entry_id' : null,
  ].filter((column): column is string => column !== null);
  if (optional.length === 0) return baseSelect;
  return `${baseSelect},\n      ${optional.join(',\n      ')}`;
}
