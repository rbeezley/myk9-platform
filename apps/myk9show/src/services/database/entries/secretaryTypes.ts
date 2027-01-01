import type { ProjectedEntryHandler } from './entryHandlerProjection';

export interface SecretaryEntry {
  id: string;
  /**
   * MYK9-1031: this entry's results line as the replica held it when the row was read (null = no
   * result yet). Hashed with its class's other lines it is the paper check's fingerprint.
   */
  results_line?: string | null;
  dog_id: string | null;
  class_id: string | null;
  trial_id: string | null;
  show_id: string | null;
  handler: string | null;
  handler_id: string | null;
  payment_status: string | null;
  entry_status: string | null;
  entry_fee: number | null;
  submitted_at: string | null;
  created_at: string | null;
  updated_at: string | null;
  armband: string | null;
  special_requests: string | null;
  jump_height: string | null;
  run_order: number | null;
  is_in_ring: boolean | null;
  is_scored: boolean | null;
  result_status: string | null;
  search_time_seconds: number | null;
  /** MYK9-2090: the UKC Nosework element time; null on every other registry and before scoring. */
  element_time_seconds?: number | null;
  total_faults: number | null;
  final_placement: number | null;
  /** MYK9-1473: points at nationals (the ranking key there); absent on the online fallback read. */
  points_earned?: number | null;
  /**
   * MYK9-1473: this placed entry is in an exact tie. 'unresolved' = a ribbon tie whose coin flip
   * is not recorded, 'shared' = a tie below 4th. Absent on the online fallback read (unknown, not
   * "no tie"). Server-derived: never written from the client.
   */
  placement_tie?: string | null;
  /** MYK9-1473: the recorded coin-flip order within a tie (1 = won); null = not recorded. */
  placement_tiebreak?: number | null;
  /**
   * MYK9-3162: this laptop placed the entry itself and its tie is still waiting for a coin flip,
   * so the printed sheet leaves it unplaced. The paperwork fingerprint hashes what prints.
   */
  placement_unplaced_on_print?: boolean;
  judge_notes: string | null;
  disqualification_reason: string | null;
  scoring_completed_at: string | null;
  check_in_status: string | null;
  /**
   * MYK9-1757: who flagged the current pull ('exhibitor' | 'staff'), server-stamped on the same
   * replicated row as check_in_status. Absent on the online fallback read and on a row cached
   * before the migration: unknown, not "nobody".
   */
  check_in_pulled_by?: string | null;
  withdrawal_reason: string | null;
  /** MYK9-632: the recognised withdrawal reason code, or null for a pull. */
  withdrawal_reason_code?: string | null;
  /** MYK9-3567: it was withdrawn or pulled before anyone accepted it (server-stamped). */
  left_before_acceptance?: boolean | null;
  /** Read-time mark (`markSupersededOffers`), never stored: an expired offer since replaced. */
  superseded_offer?: true;
  withdrawn_at?: string | null;
  payment_method: string | null;
  refund_amount: number | null;
  /** MYK9-2303: net the club paid back directly after the payout. */
  club_refunded_amount?: number | null;
  /** `entries.discount_amount` in dollars; the club-refund cap nets it out of the fee. */
  discount_amount?: number | null;
  /** MYK9-1637: server-derived; a succeeded, unrefunded Stripe order paid for this entry. */
  card_paid?: boolean | null;
  refunded_at: string | null;
  stripe_payment_intent_id: string | null;
  /**
   * Comp state is a real, persisted column, and both read paths already select
   * it -- but SecretaryEntry did not carry it, so the mapper could not set it
   * and `comped` was only ever written by the local optimistic patch. Any
   * reload dropped the Comped badge and offered "Comp" again for an entry that
   * was already comped, inviting a duplicate; `comped_reason` was unrecoverable.
   */
  comped?: boolean | null;
  comped_reason?: string | null;
  refund_decision?: string | null;
  refund_decided_at?: string | null;
  /**
   * MYK9-2099: the saved refund decisions could not be read (offline, or the read failed), so
   * `refund_decision` being null says nothing. Absent when they were read.
   */
  refund_decision_unknown?: boolean;
  /** Secretary payment bookkeeping (20260828200000). */
  payment_reference?: string | null;
  payment_received_on?: string | null;
  payment_notes?: string | null;
  registration_id: string | null;
  /**
   * MYK9-639: set on the DESTINATION of a move-up, pointing at the entry that
   * holds this run's money. The destination is created money-neutral, so every
   * fee, badge and gate on Entry Management resolves through it. Optional for
   * the same reason `payment_reference` is: a cold read against a database
   * where 20260918193300 has not been applied returns no such column.
   */
  moved_from_entry_id?: string | null;
  /** MYK9-1162: the server's verdict that this entry awaits a registration number. */
  awaiting_registration_number?: boolean | null;
  /**
   * MYK9-1930: made on this device and not uploaded yet (the replica's `_localOnly`), so the
   * server has not given it its entry form. Only the replicated read sets it.
   */
  saved_on_device_only?: boolean | null;
  registration: {
    id: string;
    confirmation_number: string;
    payment_status: string | null;
    payment_reference: string | null;
    total_amount: number | null;
    paid_amount: number | null;
    card_covered_cents: number | null;
    /** `enrollments.handler_id`: the person who placed the order, the one the form's money belongs to. */
    handler_id?: string | null;
    refund_amount: number | null;
    refund_notes: string | null;
    refunded_at: string | null;
  } | null;
  trial: {
    trial_type: string | null;
    timezone?: string | null;
    /** The trial's calendar date (YYYY-MM-DD) and its number within the show, for display. */
    trial_date?: string | null;
    trial_number?: string | null;
  } | null;
  /** Joined person for handler_id — online entries set the FK, not the legacy text. */
  handler_person: {
    id: string;
    first_name: string | null;
    last_name: string | null;
    auth_user_id: string | null;
  } | null;
  handler_identity: ProjectedEntryHandler;
  dog: {
    id: string;
    name: string;
    call_name: string | null;
    breed: string | null;
    owner: {
      id: string;
      first_name: string | null;
      last_name: string | null;
      email: string | null;
      auth_user_id: string | null;
    } | null;
  } | null;
  class: {
    id: string;
    name: string;
    class_number: string | null;
    element?: string | null;
    level?: string | null;
    max_entries: number | null;
  } | null;
}

export interface PendingEntry {
  id: string;
  showId: string;
  showName: string;
  className: string;
  handlerName: string;
  dogName: string;
  submittedAt: string;
  /** Raw entry_status — consumed by getEntryAttention() for unified classification. */
  entry_status: string | null;
  /** Raw check_in_status — consumed by getEntryAttention() for unified classification. */
  check_in_status: string | null;
}

export interface SecretaryStatusEntrySeed {
  id?: string;
  showId?: string;
  classId?: string;
  dogId?: string;
  handler?: string;
  handlerId?: string;
  armband?: string;
  registrationId?: string;
  trialId?: string;
  entryStatus?: string;
  paymentStatus?: string;
}
