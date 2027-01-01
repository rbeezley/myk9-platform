import type { CheckInStatus } from '@myk9/core';
import type { Database } from '@/types/supabase';
import { optionalColumn, optionalNumberColumn } from './optionalColumn';

/** `results_private` from a view row, or undefined when the view lacks it. */
function resultsPrivateColumn(row: unknown): boolean | undefined {
  const value = (row as Record<string, unknown>).results_private;
  return typeof value === 'boolean' ? value : undefined;
}

/**
 * `awaiting_registration_number` (MYK9-1162) from a view row, or undefined when
 * the view lacks it. Undefined reads as "not held": a row cached before the
 * migration, or a read from a view without the column, never locks scoring.
 */
function awaitingRegistrationNumberColumn(row: unknown): boolean | undefined {
  const value = (row as Record<string, unknown>).awaiting_registration_number;
  return typeof value === 'boolean' ? value : undefined;
}

/**
 * `is_finished` (MYK9-2786) from a view row: the server says the dog is done in this class
 * (scored, or a recorded absent / excused / disqualified result) without saying
 * which outcome. Undefined when the view lacks it (a row cached before the migration), which
 * reads as "not known to be finished", today's behaviour.
 */
function isFinishedColumn(row: unknown): boolean | undefined {
  const value = (row as Record<string, unknown>).is_finished;
  return typeof value === 'boolean' ? value : undefined;
}

/**
 * `left_before_acceptance` (MYK9-3567) from a view row, or undefined when the view lacks it or
 * masks it (NULL), which reads as "it held an accepted entry".
 */
function leftBeforeAcceptanceColumn(row: unknown): boolean | undefined {
  const value = (row as Record<string, unknown>).left_before_acceptance;
  return typeof value === 'boolean' ? value : undefined;
}

/**
 * Database row type from Supabase schema.
 */

export type EntryRow = Database['public']['Tables']['entries']['Row'];

/**
 * App-level Entry type with camelCase fields and sync metadata.
 */
export interface ReplicatedEntry {
  id: string;
  classId?: string | undefined;
  showId?: string | undefined;
  showDeletedAt?: string | null | undefined;
  show_deleted_at?: string | null | undefined;
  showName?: string | undefined;
  showStartDate?: string | undefined;
  showEndDate?: string | undefined;
  dogId?: string | undefined;
  dogOwnerId?: string | undefined;
  dog_owner_id?: string | undefined;
  handlerId?: string | undefined;
  armband?: string | undefined;
  handler?: string | undefined;
  status?: string | undefined;
  entryStatus?: string | undefined;

  // Check-in status (show-day flow, separate from entry_status lifecycle)
  checkInStatus?: CheckInStatus | undefined;
  check_in_status?: CheckInStatus | undefined; // snake_case alias for Supabase compatibility
  /**
   * MYK9-1757: who flagged the current pull ('exhibitor' | 'staff'), stamped by the server and
   * carried on the replication view's row, so the desk reads the flag and its source from ONE
   * row. View-only: never projected back in `entryToSupabaseRow`. Absent on rows cached before
   * migration 20261108033700, which reads as unknown.
   */
  checkInPulledBy?: string | null | undefined;
  check_in_pulled_by?: string | null | undefined;

  jumpHeight?: string | undefined;
  entryFee?: number | undefined;
  totalFees?: number | undefined;
  paymentStatus?: string | undefined;
  paymentMethod?: string | undefined;
  entrySource?: string | undefined;
  capacityOverride?: boolean | undefined;
  capacity_override?: boolean | undefined;
  isDayOfShow?: boolean | undefined;
  /** MYK9-878: write-only request marker; the server stamps who applied it. */
  juniorFeeOverrideBy?: string | undefined;
  isInRing?: boolean | undefined;
  is_in_ring?: boolean | undefined;
  runOrder?: number | undefined;
  moveUpRequested?: boolean | undefined;
  move_up_requested?: boolean | undefined;
  preferredJudge?: string | undefined;
  specialRequests?: string | null | undefined;
  special_requests?: string | null | undefined;
  /** Secretary payment bookkeeping (20260828200000). */
  paymentReference?: string | null | undefined;
  payment_reference?: string | null | undefined;
  paymentReceivedOn?: string | null | undefined;
  payment_received_on?: string | null | undefined;
  paymentNotes?: string | null | undefined;
  payment_notes?: string | null | undefined;
  withdrawalReason?: string | null | undefined;
  /**
   * MYK9-632: 'in_season' | 'judge_change' on a withdrawal, null on a pull.
   *
   * Migration 20260918041700 adds the column to
   * `view_authenticated_entry_results(_replication)`, so it now arrives on the
   * replicated row and the Edit Entry sheet reads it from the replica like
   * every other field on that sheet. `entryToSupabaseRow` still projects it
   * only when it is DEFINED: a replica row cached before that migration lands
   * (or before this build) simply lacks it, and a whole-row upload must leave
   * the server's real reason alone rather than serialize it as null.
   */
  withdrawalReasonCode?: string | null | undefined;
  withdrawal_reason_code?: string | null | undefined;
  withdrawal_reason?: string | null | undefined;
  /**
   * MYK9-639: on the DESTINATION entry of a move-up, the id of the source entry
   * it supersedes — and the ONLY link between them.
   *
   * The destination holds no money: `resolveMoneyRoot` follows this column back
   * to the entry the exhibitor actually paid for, so the pair is counted once,
   * at the amount actually paid, wherever the dog now runs.
   *
   * Migration 20260918193300 adds the column, projects it through
   * `view_authenticated_entry_results(_replication)`, and creates the two
   * functions that write it. The client never writes it directly.
   */
  movedFromEntryId?: string | null | undefined;
  moved_from_entry_id?: string | null | undefined;
  submittedAt?: string | undefined;
  registrationId?: string | undefined;
  /**
   * MYK9-659: the ORDER's human reference (`MK9-000146`), replicated so the
   * offline receipt prints the same token as the online one.
   *
   * It lives on `enrollments`, which is NOT in replication scope, and reached
   * the client only through the account read's PostgREST embed. Migration
   * 20260918193700 projects it onto the entry-results views; read with
   * `optionalColumn` because a row cached before that push simply lacks it,
   * and never projected back in `entryToSupabaseRow` — it is not an `entries`
   * column, so a whole-row upload must not try to write it.
   *
   * Carries the snake alias like every other replicated column on this
   * interface (`show_deleted_at`, `withdrawal_reason_code`,
   * `moved_from_entry_id`, `check_in_status`, …): consumers read whichever
   * casing their own code uses, and a column that broke the pattern would be
   * the one nobody thinks to look for. Both keys are filled from the same
   * `optionalColumn` call, so they can never disagree — no consumer needs to
   * `??` between them.
   */
  registrationConfirmationNumber?: string | undefined;
  registration_confirmation_number?: string | undefined;
  /**
   * MYK9-969: the server hid this row's results from this device's user (the
   * entry's people keep them private), so the result fields arrived NULL.
   * View-only like `registrationConfirmationNumber`: read from the view, never
   * projected back in `entryToSupabaseRow`. Absent (undefined) on rows cached
   * before migration 20261004152300.
   */
  resultsPrivate?: boolean | undefined;
  results_private?: boolean | undefined;
  /**
   * MYK9-1162: the server says this live entry's dog has no registration number
   * for the trial's registry, so scoring is locked until one is added. Computed
   * in the entry-results views so a ringside device that cannot read
   * dog_registrations still knows. View-only: never projected back in
   * `entryToSupabaseRow`. Absent (undefined) on rows cached before migration
   * 20261014214300, which reads as not held.
   */
  awaitingRegistrationNumber?: boolean | undefined;
  awaiting_registration_number?: boolean | undefined;
  /**
   * MYK9-2786: the server's "this dog is done in this class" verdict from the entry-results
   * views, unmasked because it never says which outcome. View-only, like the held flag above.
   * Absent on rows cached before migration 20261205211300, which reads as not finished.
   */
  isFinished?: boolean | undefined;
  is_finished?: boolean | undefined;
  /**
   * MYK9-3567: this withdrawn or scratched entry left before anyone accepted it, so the AKC and
   * UKC reports and fees leave it out. Server-stamped: never projected back in
   * `entryToSupabaseRow`. A local status write predicts it (`leftBeforeAcceptancePatch`).
   */
  leftBeforeAcceptance?: boolean | undefined;
  left_before_acceptance?: boolean | undefined;

  // MYK9-1473: read-only tie state, derived by the server's placement recalculation. Never part of
  // `entryToSupabaseRow`: a write carrying either column is refused by the direct-write guard.
  placementTie?: string | undefined;
  placement_tie?: string | undefined;
  placementTiebreak?: number | undefined;
  placement_tiebreak?: number | undefined;
  trialId?: string | undefined;
  trial_id?: string | undefined;

  // Payment/refund metadata
  discountAmount?: number | undefined;
  discount_amount?: number | undefined;
  comped?: boolean | undefined;
  compedReason?: string | null | undefined;
  comped_reason?: string | null | undefined;
  refundAmount?: number | undefined;
  refund_amount?: number | undefined;
  clubRefundedAmount?: number | undefined;
  club_refunded_amount?: number | undefined;
  cardPaid?: boolean | undefined;
  card_paid?: boolean | undefined;
  refundedAt?: string | undefined;
  refunded_at?: string | undefined;
  stripePaymentIntentId?: string | undefined;
  stripe_payment_intent_id?: string | undefined;

  // Extra fields for scoring/display (camelCase)
  isScored?: boolean | undefined;
  resultStatus?: string | undefined;
  resultText?: string | undefined;
  searchTimeSeconds?: number | undefined;
  totalScore?: number | undefined;
  totalPoints?: number | undefined;
  finalPlacement?: string | null | undefined;
  dogCallName?: string | undefined;
  dogBreed?: string | undefined;
  /** MYK9-3828: dogs.alert_behavior, masked to staff and the entry's own people by the view. */
  dogAlertBehavior?: string | undefined;
  handlerName?: string | undefined;
  armbandNumber?: string | undefined;

  disqualification_reason?: string | null | undefined;
  totalFaults?: number | undefined;
  judgeNotes?: string | null | undefined;
  scoringCompletedAt?: string | null | undefined;

  // Extra fields for scoring/display (snake_case for Compatibility)
  is_scored?: boolean | undefined;
  result_status?: string | undefined;
  result_text?: string | undefined;
  search_time_seconds?: number | undefined;
  total_score?: number | undefined;
  total_points?: number | undefined;
  final_placement?: string | undefined;
  dog_call_name?: string | undefined;
  dog_breed?: string | undefined;
  handler_name?: string | undefined;
  armband_number?: string | undefined;
  total_faults?: number | undefined;
  judge_notes?: string | null | undefined;
  scoring_completed_at?: string | null | undefined;

  // Detailed scent-work scoring (snake_case; ringside-RPC whitelisted). Persisted
  // so multi-area detail survives device loss and reaches the secretary/reports
  // instead of living only in the local scoring session.
  area1_time_seconds?: number | null | undefined;
  area2_time_seconds?: number | null | undefined;
  area3_time_seconds?: number | null | undefined;
  area4_time_seconds?: number | null | undefined;
  area5_time_seconds?: number | null | undefined;
  element_time_seconds?: number | null | undefined;
  total_correct_finds?: number | null | undefined;
  total_incorrect_finds?: number | null | undefined;
  no_finish_count?: number | null | undefined;
  points_earned?: number | null | undefined;
  /**
   * MYK9-640: two more signals that a run has STARTED. They were in the SQL
   * guard and in the client's mirror of it, but NOT in this mapper — so
   * `hasRunStarted` read them off an object that never carried them and both
   * were inert. Reading "by key" does not help when the key is never written.
   */
  points_possible?: number | null | undefined;
  scoring_started_at?: string | null | undefined;

  class_id?: string | undefined;
  entry_status?: string | undefined;
  element?: string | undefined;
  level?: string | undefined;
  areas?: number | undefined;
  timeLimit?: string | undefined;
  timeLimit2?: string | undefined;
  timeLimit3?: string | undefined;

  // Ring timing (show-day flow)
  ring_entry_time?: string | undefined;
  ring_exit_time?: string | undefined;

  // Timestamps
  createdAt?: string | undefined;
  created_at?: string | undefined;
  updated_at?: string | undefined;
  deletedAt?: string | null | undefined;
  deleted_at?: string | null | undefined;

  // Sync metadata
  _version?: number | undefined;
  _lastModified?: Date | undefined;
  _lastModifiedBy?: string | undefined;
  _syncStatus?: 'synced' | 'pending' | 'error' | 'conflict' | undefined;
  _localOnly?: boolean | undefined;
}

/**
 * Convert an app-level entry to a Supabase row, omitting app-only fields.
 */
export function entryToSupabaseRow(entry: ReplicatedEntry): Record<string, unknown> {
  // Coerce empty strings to null for UUID FK columns (Postgres rejects '' as invalid UUID)
  const fk = (v: string | undefined): string | null => v || null;

  return {
    id: entry.id,
    class_id: fk(entry.classId),
    show_id: fk(entry.showId),
    dog_id: fk(entry.dogId),
    handler_id: fk(entry.handlerId),
    armband: entry.armband ?? null,
    handler: entry.handler ?? null,
    entry_status: entry.entryStatus ?? null,
    check_in_status: entry.checkInStatus ?? entry.check_in_status ?? 'no-status',
    jump_height: entry.jumpHeight ?? null,
    entry_fee: entry.entryFee ?? null,
    payment_status: entry.paymentStatus ?? null,
    payment_method: entry.paymentMethod ?? null,
    entry_source: entry.entrySource ?? 'myk9',
    capacity_override: entry.capacityOverride ?? entry.capacity_override ?? false,
    is_day_of_show: entry.isDayOfShow ?? null,
    run_order: entry.runOrder ?? null,
    move_up_requested: entry.moveUpRequested ?? entry.move_up_requested ?? null,
    preferred_judge: entry.preferredJudge ?? null,
    special_requests:
      entry.specialRequests !== undefined
        ? entry.specialRequests
        : entry.special_requests !== undefined
          ? entry.special_requests
          : null,
    payment_reference:
      entry.paymentReference !== undefined ? entry.paymentReference : entry.payment_reference,
    payment_received_on:
      entry.paymentReceivedOn !== undefined ? entry.paymentReceivedOn : entry.payment_received_on,
    payment_notes: entry.paymentNotes !== undefined ? entry.paymentNotes : entry.payment_notes,
    withdrawal_reason:
      entry.withdrawalReason !== undefined
        ? entry.withdrawalReason
        : entry.withdrawal_reason !== undefined
          ? entry.withdrawal_reason
          : null,
    // MYK9-632: present ONLY when this row actually carries it, for the same
    // reason the scent-work columns below are conditional — a row cached before
    // migration 20260918041700 has no reason code, and `?? null` here would
    // wipe a real one on the next whole-row upload.
    ...(entry.withdrawalReasonCode !== undefined
      ? { withdrawal_reason_code: entry.withdrawalReasonCode }
      : entry.withdrawal_reason_code !== undefined
        ? { withdrawal_reason_code: entry.withdrawal_reason_code }
        : {}),
    // MYK9-639: the supersession link, emitted ONLY when this row actually
    // carries one. A null would be a real clear, and `updateEntry` rebuilds the
    // whole row for every unrelated edit — a device holding a row cached before
    // the column existed would otherwise unlink a move-up someone else made.
    //
    // `comped`, `comped_reason` and `discount_amount` are deliberately NOT here.
    // They were added only to carry money onto a move-up destination; money no
    // longer moves, and emitting them on every whole-row upload made columns
    // that were previously never written last-write-wins from any replica.
    ...(entry.movedFromEntryId != null
      ? { moved_from_entry_id: entry.movedFromEntryId }
      : entry.moved_from_entry_id != null
        ? { moved_from_entry_id: entry.moved_from_entry_id }
        : {}),
    ...(entry.juniorFeeOverrideBy ? { junior_fee_override_by: entry.juniorFeeOverrideBy } : {}),
    submitted_at: entry.submittedAt ?? null,
    registration_id: fk(entry.registrationId),
    trial_id: fk(entry.trialId ?? entry.trial_id),
    is_scored: entry.isScored ?? entry.is_scored ?? null,
    result_status: entry.resultStatus ?? entry.result_status ?? null,
    disqualification_reason: entry.disqualification_reason ?? null,
    search_time_seconds: entry.searchTimeSeconds ?? entry.search_time_seconds ?? null,
    total_score:
      entry.totalScore ?? entry.total_score ?? entry.totalPoints ?? entry.total_points ?? null,
    total_faults: entry.totalFaults ?? entry.total_faults ?? null,
    judge_notes: entry.judgeNotes ?? entry.judge_notes ?? null,
    scoring_completed_at: entry.scoringCompletedAt ?? entry.scoring_completed_at ?? null,
    // Detailed scent-work scoring (ringside-RPC whitelisted). Include a column
    // ONLY when the local row actually has it (`!== undefined`), NOT `?? null`.
    // An entry replica cached before these fields were mapped lacks them; a
    // full-row direct UPDATE (e.g. a manager editing a non-ringside column)
    // would otherwise serialize them as null and wipe already-saved area
    // times/counts/points on the server. Omitting an unset column leaves the
    // server value untouched; an explicit null (a real clear) is still written.
    ...(entry.area1_time_seconds !== undefined && {
      area1_time_seconds: entry.area1_time_seconds,
    }),
    ...(entry.area2_time_seconds !== undefined && {
      area2_time_seconds: entry.area2_time_seconds,
    }),
    ...(entry.area3_time_seconds !== undefined && {
      area3_time_seconds: entry.area3_time_seconds,
    }),
    ...(entry.area4_time_seconds !== undefined && {
      area4_time_seconds: entry.area4_time_seconds,
    }),
    ...(entry.area5_time_seconds !== undefined && {
      area5_time_seconds: entry.area5_time_seconds,
    }),
    ...(entry.element_time_seconds !== undefined && {
      element_time_seconds: entry.element_time_seconds,
    }),
    ...(entry.total_correct_finds !== undefined && {
      total_correct_finds: entry.total_correct_finds,
    }),
    ...(entry.total_incorrect_finds !== undefined && {
      total_incorrect_finds: entry.total_incorrect_finds,
    }),
    ...(entry.no_finish_count !== undefined && { no_finish_count: entry.no_finish_count }),
    ...(entry.points_earned !== undefined && { points_earned: entry.points_earned }),
    ...(entry.points_possible !== undefined && { points_possible: entry.points_possible }),
    // Only write placement if result is qualified — NQ/absent/etc. should never have a placement
    final_placement:
      entry.resultStatus && entry.resultStatus !== 'qualified'
        ? null
        : entry.finalPlacement != null
          ? Number(entry.finalPlacement)
          : entry.final_placement != null
            ? Number(entry.final_placement)
            : null,
    ring_entry_time: entry.ring_entry_time ?? null,
    ring_exit_time: entry.ring_exit_time ?? null,
    // A queued live-row UPDATE can finish after a secretary's direct soft
    // delete. Never send null here, or that older UPDATE would restore it.
    ...((entry.deletedAt ?? entry.deleted_at) && {
      deleted_at: entry.deletedAt ?? entry.deleted_at,
    }),
    updated_at: new Date().toISOString(),
  };
}

/**
 * Convert database row to app Entry type.
 *
 * Exported for unit testing the field mapping (notably the embedded
 * `dogs(call_name, breed, owner_id)` -> dog display and ownership fields).
 */
export function rowToEntry(row: EntryRow): ReplicatedEntry {
  const dbRow = row as EntryRow & Record<string, unknown>;
  const dog = dbRow.dogs as
    | { call_name?: string | null; breed?: string | null; owner_id?: string | null }
    | null
    | undefined;

  return {
    id: String(row.id),
    classId: row.class_id ?? undefined,
    showId: row.show_id ?? undefined,
    showDeletedAt: optionalColumn(row, 'show_deleted_at'),
    show_deleted_at: optionalColumn(row, 'show_deleted_at'),
    showName: optionalColumn(row, 'source_show_name'),
    showStartDate: optionalColumn(row, 'source_show_start_date'),
    showEndDate: optionalColumn(row, 'source_show_end_date'),
    dogId: row.dog_id ?? undefined,
    dogOwnerId: dog?.owner_id ?? optionalColumn(row, 'dog_owner_id'),
    dog_owner_id: dog?.owner_id ?? optionalColumn(row, 'dog_owner_id'),
    handlerId: row.handler_id ?? undefined,
    armband: row.armband ?? undefined,
    handler: row.handler ?? undefined,
    status: (dbRow.status as string | undefined) ?? undefined,
    entryStatus: row.entry_status ?? undefined,
    checkInStatus: (dbRow.check_in_status as CheckInStatus) ?? 'no-status',
    check_in_status: (dbRow.check_in_status as CheckInStatus) ?? 'no-status',
    // MYK9-1757. `optionalColumn` on purpose: until the migration is pushed the view does not
    // return it, and the generated row type cannot know it. Absent reads as unknown.
    checkInPulledBy: optionalColumn(row, 'check_in_pulled_by'),
    check_in_pulled_by: optionalColumn(row, 'check_in_pulled_by'),
    jumpHeight: row.jump_height ?? undefined,
    entryFee: row.entry_fee ?? undefined,
    totalFees: (dbRow.total_fees as number | undefined) ?? undefined,
    paymentStatus: row.payment_status ?? undefined,
    paymentMethod: row.payment_method ?? undefined,
    discountAmount: row.discount_amount ?? undefined,
    discount_amount: row.discount_amount ?? undefined,
    comped: row.comped ?? undefined,
    compedReason: row.comped_reason ?? undefined,
    comped_reason: row.comped_reason ?? undefined,
    entrySource: (dbRow.entry_source as string | undefined) ?? undefined,
    capacityOverride: (dbRow.capacity_override as boolean | undefined) ?? false,
    capacity_override: (dbRow.capacity_override as boolean | undefined) ?? false,
    isDayOfShow: row.is_day_of_show ?? undefined,
    isInRing: row.is_in_ring ?? undefined,
    is_in_ring: row.is_in_ring ?? undefined,
    runOrder: row.run_order ?? undefined,
    moveUpRequested: row.move_up_requested ?? undefined,
    move_up_requested: row.move_up_requested ?? undefined,
    preferredJudge: row.preferred_judge ?? undefined,
    specialRequests: row.special_requests ?? undefined,
    // Generated Database types will carry these once migration 20260828200000 is
    // applied and `generate_typescript_types` is re-run; until then the row type
    // cannot know them, so read them defensively rather than assert the shape.
    paymentReference: optionalColumn(row, 'payment_reference'),
    paymentReceivedOn: optionalColumn(row, 'payment_received_on'),
    paymentNotes: optionalColumn(row, 'payment_notes'),
    special_requests: row.special_requests ?? undefined,
    withdrawalReason: row.withdrawal_reason ?? undefined,
    withdrawal_reason: row.withdrawal_reason ?? undefined,
    // MYK9-632. `optionalColumn` on purpose: until migration 20260918041700 is
    // pushed the view does not return this column at all, and the generated row
    // type cannot know it. Absent reads as `undefined`, which the badge renders
    // as the bare word "Withdrawn" — never as "Pulled".
    withdrawalReasonCode: optionalColumn(row, 'withdrawal_reason_code'),
    withdrawal_reason_code: optionalColumn(row, 'withdrawal_reason_code'),
    // MYK9-639. `optionalColumn` for the same reason: until migration
    // 20260918193300 is pushed the view does not return this column at all.
    movedFromEntryId: optionalColumn(row, 'moved_from_entry_id'),
    moved_from_entry_id: optionalColumn(row, 'moved_from_entry_id'),
    submittedAt: row.submitted_at ?? undefined,
    registrationId: row.registration_id ?? undefined,
    // MYK9-659. `optionalColumn` on purpose: until migration 20260918193700
    // is pushed the view does not return this column, and the generated row
    // type cannot know it. Absent reads as `undefined`, and the offline
    // receipt then prints no reference at all rather than a raw UUID.
    registrationConfirmationNumber: optionalColumn(row, 'registration_confirmation_number'),
    registration_confirmation_number: optionalColumn(row, 'registration_confirmation_number'),
    // MYK9-969. A boolean, so not `optionalColumn` (strings only); absent
    // until the migration is pushed, which reads as "not private".
    resultsPrivate: resultsPrivateColumn(row),
    results_private: resultsPrivateColumn(row),
    awaitingRegistrationNumber: awaitingRegistrationNumberColumn(row),
    awaiting_registration_number: awaitingRegistrationNumberColumn(row),
    isFinished: isFinishedColumn(row),
    is_finished: isFinishedColumn(row),
    leftBeforeAcceptance: leftBeforeAcceptanceColumn(row),
    left_before_acceptance: leftBeforeAcceptanceColumn(row),
    // MYK9-1473. `optionalColumn` on purpose: until the migration is pushed the view does not
    // return these, and the generated row type cannot know them. Absent reads as no tie.
    placementTie: optionalColumn(row, 'placement_tie'),
    placement_tie: optionalColumn(row, 'placement_tie'),
    placementTiebreak: optionalNumberColumn(row, 'placement_tiebreak'),
    placement_tiebreak: optionalNumberColumn(row, 'placement_tiebreak'),
    trialId: row.trial_id ?? undefined,
    trial_id: row.trial_id ?? undefined,
    refundAmount: row.refund_amount ?? undefined,
    refund_amount: row.refund_amount ?? undefined,
    clubRefundedAmount: row.club_refunded_amount ?? undefined,
    club_refunded_amount: row.club_refunded_amount ?? undefined,
    // MYK9-1637: server-derived, read-only. Never emitted by the upload path.
    cardPaid: row.card_paid ?? undefined,
    card_paid: row.card_paid ?? undefined,
    refundedAt: row.refunded_at ?? undefined,
    refunded_at: row.refunded_at ?? undefined,
    stripePaymentIntentId: row.stripe_payment_intent_id ?? undefined,
    stripe_payment_intent_id: row.stripe_payment_intent_id ?? undefined,

    // CamelCase fields
    disqualification_reason: (dbRow.disqualification_reason as string | undefined) ?? undefined,
    totalFaults: (dbRow.total_faults as number | undefined) ?? undefined,
    judgeNotes: (dbRow.judge_notes as string | undefined) ?? undefined,
    scoringCompletedAt: (dbRow.scoring_completed_at as string | undefined) ?? undefined,
    isScored: (dbRow.is_scored as boolean | undefined) ?? false,
    resultStatus: (dbRow.result_status as string | undefined) ?? undefined,
    resultText: (dbRow.result_text as string | undefined) ?? undefined,
    searchTimeSeconds: (dbRow.search_time_seconds as number | undefined) ?? undefined,
    totalScore: (dbRow.total_score as number | undefined) ?? undefined,
    totalPoints:
      (dbRow.total_score as number | undefined) ??
      (dbRow.total_points as number | undefined) ??
      undefined,
    finalPlacement: dbRow.final_placement != null ? String(dbRow.final_placement) : undefined,
    dogCallName: dog?.call_name ?? (dbRow.dog_call_name as string | undefined) ?? undefined,
    dogBreed: dog?.breed ?? (dbRow.dog_breed as string | undefined) ?? undefined,
    dogAlertBehavior: (dbRow.dog_alert_behavior as string | null) ?? undefined,
    handlerName: row.handler ?? undefined,
    armbandNumber: row.armband ?? undefined,

    // Snake_case fields (compatibility)
    is_scored: (dbRow.is_scored as boolean | undefined) ?? false,
    result_status: (dbRow.result_status as string | undefined) ?? undefined,
    result_text: (dbRow.result_text as string | undefined) ?? undefined,
    search_time_seconds: (dbRow.search_time_seconds as number | undefined) ?? undefined,
    total_score: (dbRow.total_score as number | undefined) ?? undefined,
    total_points:
      (dbRow.total_score as number | undefined) ??
      (dbRow.total_points as number | undefined) ??
      undefined,
    final_placement: dbRow.final_placement != null ? String(dbRow.final_placement) : undefined,
    dog_call_name: dog?.call_name ?? (dbRow.dog_call_name as string | undefined) ?? undefined,
    dog_breed: dog?.breed ?? (dbRow.dog_breed as string | undefined) ?? undefined,
    handler_name: row.handler ?? undefined,
    armband_number: row.armband ?? undefined,
    total_faults: (dbRow.total_faults as number | undefined) ?? undefined,
    judge_notes: (dbRow.judge_notes as string | undefined) ?? undefined,
    scoring_completed_at: (dbRow.scoring_completed_at as string | undefined) ?? undefined,
    // Detailed scent-work scoring — read back so a full-row direct UPDATE
    // doesn't null out server values it didn't intend to change.
    area1_time_seconds: (dbRow.area1_time_seconds as number | undefined) ?? undefined,
    area2_time_seconds: (dbRow.area2_time_seconds as number | undefined) ?? undefined,
    area3_time_seconds: (dbRow.area3_time_seconds as number | undefined) ?? undefined,
    area4_time_seconds: (dbRow.area4_time_seconds as number | undefined) ?? undefined,
    area5_time_seconds: (dbRow.area5_time_seconds as number | undefined) ?? undefined,
    element_time_seconds: (dbRow.element_time_seconds as number | undefined) ?? undefined,
    total_correct_finds: (dbRow.total_correct_finds as number | undefined) ?? undefined,
    total_incorrect_finds: (dbRow.total_incorrect_finds as number | undefined) ?? undefined,
    no_finish_count: (dbRow.no_finish_count as number | undefined) ?? undefined,
    points_earned: (dbRow.points_earned as number | undefined) ?? undefined,
    // MYK9-640: the two signals the run-started guard could not see.
    points_possible: (dbRow.points_possible as number | undefined) ?? undefined,
    scoring_started_at: optionalColumn(row, 'scoring_started_at'),
    class_id: row.class_id ?? undefined,
    entry_status: row.entry_status ?? undefined,
    element: (dbRow.element as string | undefined) ?? undefined,
    level: (dbRow.level as string | undefined) ?? undefined,
    areas: (dbRow.area_count as number | undefined) ?? undefined,
    timeLimit: dbRow.time_limit_seconds ? String(dbRow.time_limit_seconds as number) : undefined,
    timeLimit2: dbRow.time_limit_area2_seconds
      ? String(dbRow.time_limit_area2_seconds as number)
      : undefined,
    timeLimit3: dbRow.time_limit_area3_seconds
      ? String(dbRow.time_limit_area3_seconds as number)
      : undefined,

    // Ring timing
    ring_entry_time: row.ring_entry_time ?? undefined,
    ring_exit_time: row.ring_exit_time ?? undefined,

    // Timestamps
    createdAt: row.created_at ?? undefined,
    created_at: row.created_at ?? undefined,
    updated_at: row.updated_at ?? undefined,
    deletedAt: row.deleted_at ?? undefined,
    deleted_at: row.deleted_at ?? undefined,
  };
}
