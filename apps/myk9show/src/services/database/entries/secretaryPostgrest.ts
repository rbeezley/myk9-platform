import { logQuery, supabase } from '../supabaseClient';
import { stampServerHeldFlags } from './serverHeldFlags';
import { isPlacementTieSchemaUnavailable } from '@/features/payments/pullRefundSchemaCompatibility';
import { projectPostgrestEntryHandlerIdentity } from './entryHandlerReadBoundary';
import { readAllEntryPages, type KeysetPageQuery } from './entryPagedRead';
import { rowToEntry, type EntryRow } from '@/services/replication/ReplicatedEntriesTable.mapper';
import { replicatedEntryResultsLine } from '@/services/replication/replicatedEntryResultsLine';
import type { SecretaryEntry } from './secretaryTypes';

export interface SecretaryPullMetadata {
  id: string;
  withdrawn_at: string | null;
  refund_decision: string | null;
  refund_decided_at: string | null;
}

const SECRETARY_ENTRIES_BASE_SELECT = `
        id,
        dog_id,
        class_id,
        trial_id,
        show_id,
        handler,
        handler_id,
        payment_status,
        entry_status,
        entry_fee,
        submitted_at,
        created_at,
        updated_at,
        armband,
        special_requests,
        jump_height,
        run_order,
        is_in_ring,
        is_scored,
        result_status,
        search_time_seconds,
        element_time_seconds,
        area1_time_seconds,
        area2_time_seconds,
        area3_time_seconds,
        area4_time_seconds,
        area5_time_seconds,
        total_correct_finds,
        total_incorrect_finds,
        no_finish_count,
        total_score,
        total_faults,
        final_placement,
        points_earned,
        judge_notes,
        disqualification_reason,
        scoring_completed_at,
        check_in_status,
        withdrawal_reason,
        withdrawal_reason_code,
        left_before_acceptance,
        payment_method,
        refund_amount,
        club_refunded_amount,
        discount_amount,
        card_paid,
        refunded_at,
        stripe_payment_intent_id,
        comped,
        comped_reason,
        registration_id,
        handler_person:handler_id (
          id,
          first_name,
          last_name,
          auth_user_id
        ),
        registration:registration_id (
          id,
          confirmation_number,
          payment_status,
          payment_reference,
          total_amount,
          paid_amount,
          card_covered_cents,
          handler_id,
          refund_amount,
          refund_notes,
          refunded_at
        ),
        trial:trial_id (
          trial_type,
          timezone,
          trial_date:date,
          trial_number
        ),
        dog:dog_id (
          id,
          name,
          call_name,
          breed,
          owner:owner_id (
            id,
            first_name,
            last_name,
            email,
            auth_user_id
          )
        ),
        class:class_id (
          id,
          name,
          class_number,
          element,
          level,
          max_entries
        )
      `;

/**
 * MYK9-639's supersession link, appended only when the schema has it.
 *
 * PostgREST fails the WHOLE request with 42703 on an unknown column, and
 * migration 20260918193300 is applied by hand after the merge — so naming it
 * unconditionally would make the cold-store read (a brand-new show, a fresh
 * device) fail outright for the length of the deploy window.
 */
const MOVE_UP_LINK_COLUMN = `,
        moved_from_entry_id`;

/** MYK9-1473's tie state, appended on the same terms (20261029043900). */
const PLACEMENT_TIE_COLUMNS = `,
        placement_tie,
        placement_tiebreak`;

/** Secretary payment bookkeeping (20260828200000, applied; MYK9-654 retired its compat arm). */
const SECRETARY_ENTRIES_SELECT = `${SECRETARY_ENTRIES_BASE_SELECT},
        payment_reference,
        payment_received_on,
        payment_notes`;

function compareCreatedAtAscending(a: Record<string, unknown>, b: Record<string, unknown>) {
  const aAt = a.created_at ? String(a.created_at) : null;
  const bAt = b.created_at ? String(b.created_at) : null;
  if (aAt !== bAt) {
    if (aAt === null) return 1;
    if (bAt === null) return -1;
    // Date.parse, as compareNewestFirst does: Postgres trims trailing zeros, so the strings of two
    // stamps in one second need not sort as their instants do.
    const byInstant = Date.parse(aAt) - Date.parse(bAt);
    if (byInstant !== 0) return byInstant;
  }
  return String(a.id).localeCompare(String(b.id));
}

export async function postgrestGetSecretaryEntriesForShow(
  showId: string,
  startTime: number,
  operation: string
): Promise<{ data: SecretaryEntry[]; error: null }> {
  // Reads the gated result view, NOT `public.entries`. 20260620001929 revoked the
  // scored columns (result_status, search_time_seconds, total_faults,
  // final_placement, judge_notes, disqualification_reason) from `authenticated`
  // and re-exposed them through this owner-run view, whose row gate includes
  // `access.can_manage`. Selecting them off `entries` fails the WHOLE request with
  // 42501, which is what made this cold-store fallback -- the path that runs on a
  // brand-new show or a fresh device -- render "Couldn't load entries".
  // This is also the relation `ReplicatedEntriesTable` pulls, so both secretary
  // read paths now agree on columns as well as rows.
  let includePlacementTie = true;
  // Paged past PostgREST's `max_rows` (1000): one unpaged select silently dropped every entry
  // beyond the first thousand of a large show. The pager owns the move-up link fallback.
  const readAll = () =>
    readAllEntryPages(
      withLink =>
        supabase
          .from('view_authenticated_entry_results')
          .select(
            SECRETARY_ENTRIES_SELECT +
              (withLink ? MOVE_UP_LINK_COLUMN : '') +
              (includePlacementTie ? PLACEMENT_TIE_COLUMNS : '')
          )
          .eq('show_id', showId)
          .is('deleted_at', null) as unknown as KeysetPageQuery,
      operation
    );

  // PostgREST names one unknown column per failure, so drop the optional tie set once it is named.
  let rows: Record<string, unknown>[];
  try {
    rows = await readAll();
  } catch (caught) {
    if (!includePlacementTie || !isPlacementTieSchemaUnavailable(caught as { message?: string })) {
      logQuery('entries', operation, Date.now() - startTime, (caught as Error).message);
      throw caught;
    }
    includePlacementTie = false;
    rows = await readAll();
  }

  logQuery('entries', operation, Date.now() - startTime);

  // The pager returns id order; the roster is presented oldest first (null created_at last).
  const entries = rows.sort(compareCreatedAtAscending).map(row => {
    const entry = row as unknown as SecretaryEntry;
    return {
      ...entry,
      // MYK9-3860: Finish > Results skips a class whose rows carry no results line. Built
      // exactly as the device copy builds it, so both reads hash to the same fingerprint.
      results_line: replicatedEntryResultsLine(rowToEntry(row as unknown as EntryRow)),
      handler_identity: projectPostgrestEntryHandlerIdentity(
        row as unknown as Record<string, unknown>
      ),
    };
  });

  // The view carries the scored columns but NOT the pull/refund bookkeeping
  // (`withdrawn_at`, `refund_decision`, `refund_decided_at`), which live only on
  // `entries` -- where they are allowlisted for `authenticated`, so reading them
  // separately is legal. This mirrors what the replicated path does; without it
  // the cold-store fallback would render every scratched entry as "no saved
  // decision" and invite a second refund.
  // Reconciliation is online-only and must not fail the whole read. A failure is `null`, not an
  // empty map, so no denied refund reads as undecided (MYK9-2099).
  const pullMetadata = await postgrestGetSecretaryPullMetadataMap(showId).catch(() => null);

  for (const entry of entries) {
    if (pullMetadata === null) {
      entry.refund_decision_unknown = true;
      continue;
    }
    const meta = pullMetadata.get(entry.id);
    if (!meta) continue;
    entry.withdrawn_at = meta.withdrawn_at;
    entry.refund_decision = meta.refund_decision;
    entry.refund_decided_at = meta.refund_decided_at;
  }

  // MYK9-1162: the held verdict, read apart so a database without the column fails open.
  return { data: await stampServerHeldFlags(entries), error: null };
}

/**
 * Online-only reconciliation metadata layered over the offline entry replica.
 *
 * MYK9-632 widened the row scope from `scratched` alone to BOTH terminal exhibitor
 * states. 'scratched' is a pull and 'withdrawn' is a withdrawal, and the secretary
 * now has to tell them apart. The reason code is NOT read here (MYK9-2741): it rides
 * the entries view and the replicated row.
 */
export async function postgrestGetSecretaryPullMetadataMap(
  showId: string
): Promise<Map<string, SecretaryPullMetadata>> {
  // Every column here is migration-backed and applied (20260722160000,
  // 20260918041700); MYK9-654 retired the per-column compat retries.
  // MYK9-2099: every removal that can carry a refund decision (a no-show is entry_status
  // 'absent'), read in full: PostgREST caps one response at 1000 rows, and a truncated read
  // would show a denied refund as undecided. A failed page throws, and the caller then treats
  // every decision as unknown.
  const data = await readAllEntryPages(
    () =>
      supabase
        .from('entries')
        .select('id, withdrawn_at, refund_decision, refund_decided_at')
        .eq('show_id', showId)
        .in('entry_status', ['scratched', 'withdrawn', 'absent']) as unknown as KeysetPageQuery,
    'get_secretary_pull_metadata'
  );

  const rows = data as unknown as Array<
    Pick<SecretaryPullMetadata, 'id' | 'withdrawn_at'> &
      Partial<Pick<SecretaryPullMetadata, 'refund_decision' | 'refund_decided_at'>>
  >;
  return new Map(
    rows.map(metadata => [
      metadata.id,
      {
        id: metadata.id,
        withdrawn_at: metadata.withdrawn_at,
        refund_decision: metadata.refund_decision ?? null,
        refund_decided_at: metadata.refund_decided_at ?? null,
      },
    ])
  );
}
