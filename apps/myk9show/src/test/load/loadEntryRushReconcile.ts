/**
 * Entry-rush reconciliation (MYK9-3024, PR 2 of 3).
 *
 * After a rush step settles, two independent checks decide whether money and capacity stayed
 * exact:
 *
 * 1. Database invariants (RUSH_RECONCILE_SQL, one row of counts, each one a violation when
 *    non-zero): duplicate entries, overfilled classes, waitlist order, charges that were never
 *    settled, charges with no entry and no queued refund, entries with no matching charge.
 * 2. The driver's ledger against the database (compareRushLedger): every line an exhibitor
 *    submitted ended in exactly one place, and every checkout the browser saw paid has a settled
 *    fulfilment. This is what catches a LOST entry, which no database-only query can see.
 *
 * Read-only. Every query is scoped to the rush show (loadEntryRush.ts ids).
 */
import { RUSH_SHOW_ID, RUSH_TRIAL_ID } from './loadEntryRush';

/** The statuses `class_entry_availability` counts against capacity (migration 20261207053300). */
const CAPACITY_STATUSES = `'submitted', 'paid', 'confirmed', 'checked-in', 'competing', 'in-ring', 'pending-payment', 'move-up-requested', 'waitlisted'`;
/** Live, non-cancelled entries. */
const LIVE_ENTRY = `e.deleted_at IS NULL AND COALESCE(e.entry_status, '') NOT IN ('withdrawn', 'cancelled', 'scratched')`;
const RUSH_SESSIONS = `(SELECT f.stripe_checkout_session_id FROM public.cart_fulfillments f WHERE f.show_id = '${RUSH_SHOW_ID}'::uuid)`;
const UNSERVED = `('waitlisted', 'denied', 'failed')`;

export const RUSH_RECONCILE_LABELS = [
  'duplicate_entries',
  'duplicate_waiting',
  'entered_and_waiting',
  'overfilled_classes',
  'waitlist_position_duplicates',
  'waitlist_order_inversions',
  'unsettled_fulfilments',
  'unworked_lines',
  'orders_not_matching_lines',
  'unserved_without_refund',
  'paid_entries_without_charge',
  'unpaid_entries',
  'carts_stuck_fulfilling',
] as const;
export type RushReconcileLabel = (typeof RUSH_RECONCILE_LABELS)[number];

const RUSH_RECONCILE_EXPLANATIONS: Readonly<Record<RushReconcileLabel, string>> = {
  duplicate_entries: 'a dog has more than one live entry in the same class',
  duplicate_waiting: 'a dog waits twice in the same class',
  entered_and_waiting: 'a dog is both entered in and waiting for the same class',
  overfilled_classes: 'a limited class holds more entries than its limit',
  waitlist_position_duplicates: 'two waiting dogs share a position in one class',
  waitlist_order_inversions: 'a later arrival waits ahead of an earlier one',
  unsettled_fulfilments: 'a paid checkout never finished fulfilment',
  unworked_lines: 'a paid line has no recorded outcome',
  orders_not_matching_lines: "an order's entries are not exactly its paid lines",
  unserved_without_refund: 'a charged line got no entry and no refund was queued',
  paid_entries_without_charge: 'an entry is marked paid with no fulfilled line paying it',
  unpaid_entries: 'an entry was created but never paid',
  carts_stuck_fulfilling: 'a cart is still mid-fulfilment',
};

/** One row, one column per label, in RUSH_RECONCILE_LABELS order. */
export const RUSH_RECONCILE_SQL = `SELECT
  (SELECT count(*) FROM (
     SELECT 1 FROM public.entries e
      WHERE e.show_id = '${RUSH_SHOW_ID}'::uuid AND ${LIVE_ENTRY} AND e.entry_status <> 'waitlisted'
      GROUP BY e.dog_id, e.class_id HAVING count(*) > 1) d),
  (SELECT count(*) FROM (
     SELECT 1 FROM public.waitlist_entries w JOIN public.classes c ON c.id = w.class_id
      WHERE c.trial_id = '${RUSH_TRIAL_ID}'::uuid AND w.status = 'waiting'
      GROUP BY w.dog_id, w.class_id HAVING count(*) > 1) d),
  (SELECT count(*) FROM public.waitlist_entries w JOIN public.classes c ON c.id = w.class_id
     WHERE c.trial_id = '${RUSH_TRIAL_ID}'::uuid AND w.status = 'waiting'
       AND EXISTS (SELECT 1 FROM public.entries e
                    WHERE e.class_id = w.class_id AND e.dog_id = w.dog_id
                      AND ${LIVE_ENTRY} AND e.entry_status <> 'waitlisted')),
  (SELECT count(*) FROM public.classes c
     WHERE c.trial_id = '${RUSH_TRIAL_ID}'::uuid AND c.max_entries IS NOT NULL
       AND (SELECT count(*) FROM public.entries e
             WHERE e.class_id = c.id AND e.deleted_at IS NULL
               AND e.entry_status IN (${CAPACITY_STATUSES})) > c.max_entries),
  (SELECT count(*) FROM (
     SELECT 1 FROM public.waitlist_entries w JOIN public.classes c ON c.id = w.class_id
      WHERE c.trial_id = '${RUSH_TRIAL_ID}'::uuid AND w.status = 'waiting'
      GROUP BY w.class_id, w.position HAVING count(*) > 1) d),
  (SELECT count(*) FROM public.waitlist_entries a
     JOIN public.waitlist_entries b ON b.class_id = a.class_id AND b.id <> a.id
     JOIN public.classes c ON c.id = a.class_id
     WHERE c.trial_id = '${RUSH_TRIAL_ID}'::uuid AND a.status = 'waiting' AND b.status = 'waiting'
       AND a.position < b.position AND a.created_at > b.created_at),
  (SELECT count(*) FROM public.cart_fulfillments f
     WHERE f.show_id = '${RUSH_SHOW_ID}'::uuid AND f.completed_at IS NULL),
  (SELECT count(*) FROM public.cart_fulfillment_lines l
     WHERE l.stripe_checkout_session_id IN ${RUSH_SESSIONS} AND l.outcome IS NULL),
  (SELECT count(*) FROM public.cart_fulfillments f
     LEFT JOIN public.stripe_orders o ON o.stripe_checkout_session_id = f.stripe_checkout_session_id
     WHERE f.show_id = '${RUSH_SHOW_ID}'::uuid AND f.completed_at IS NOT NULL
       AND (o.id IS NULL
            OR (SELECT COALESCE(array_agg(x ORDER BY x), '{}') FROM unnest(COALESCE(o.entry_ids, '{}')) AS x)
               IS DISTINCT FROM
               (SELECT COALESCE(array_agg(l.entry_id ORDER BY l.entry_id), '{}')
                  FROM public.cart_fulfillment_lines l
                 WHERE l.stripe_checkout_session_id = f.stripe_checkout_session_id
                   AND l.outcome IN ('created_entry', 'paid_existing')))),
  (SELECT count(*) FROM (
     SELECT DISTINCT l.stripe_checkout_session_id FROM public.cart_fulfillment_lines l
      WHERE l.stripe_checkout_session_id IN ${RUSH_SESSIONS} AND l.outcome IN ${UNSERVED}
        AND NOT EXISTS (SELECT 1 FROM public.refund_requests r
                         WHERE r.stripe_checkout_session_id = l.stripe_checkout_session_id
                           AND r.amount_cents > 0)) d),
  (SELECT count(*) FROM public.entries e
     WHERE e.show_id = '${RUSH_SHOW_ID}'::uuid AND ${LIVE_ENTRY}
       AND (e.payment_status = 'paid' OR e.card_paid)
       AND NOT EXISTS (SELECT 1 FROM public.cart_fulfillment_lines l
                        WHERE l.paid_entry_id = e.id
                          AND l.outcome IN ('created_entry', 'paid_existing')
                          AND l.stripe_checkout_session_id IN ${RUSH_SESSIONS})),
  (SELECT count(*) FROM public.entries e
     WHERE e.show_id = '${RUSH_SHOW_ID}'::uuid AND ${LIVE_ENTRY} AND e.entry_status <> 'waitlisted'
       AND COALESCE(e.payment_status, '') <> 'paid' AND NOT e.card_paid),
  (SELECT count(*) FROM public.entry_carts ec
     WHERE ec.show_id = '${RUSH_SHOW_ID}'::uuid AND ec.status = 'fulfilling');`;

export type RushReconcileCounts = Record<RushReconcileLabel, number>;

function parseCountRow<L extends string>(
  output: string,
  labels: readonly L[],
  what: string
): Record<L, number> {
  const fields = output.trim().split('|');
  if (fields.length !== labels.length) {
    throw new Error(`${what} returned ${fields.length} fields; expected ${labels.length}.`);
  }
  const counts = {} as Record<L, number>;
  labels.forEach((label, index) => {
    const value = Number(fields[index]);
    if (fields[index] === '' || !Number.isInteger(value) || value < 0) {
      throw new Error(`${what} returned an unreadable ${label} count: "${fields[index]}".`);
    }
    counts[label] = value;
  });
  return counts;
}

/** Parses `psql -At -F '|'` output of RUSH_RECONCILE_SQL. Throws on anything unreadable. */
export function parseRushReconcile(output: string): RushReconcileCounts {
  return parseCountRow(output, RUSH_RECONCILE_LABELS, 'Rush reconciliation');
}

/** One sentence per non-zero invariant; empty means the database is consistent. */
export function rushReconcileViolations(counts: RushReconcileCounts): string[] {
  return RUSH_RECONCILE_LABELS.filter(label => counts[label] !== 0).map(
    label => `${counts[label]} × ${RUSH_RECONCILE_EXPLANATIONS[label]} (${label}).`
  );
}

// ── The driver's ledger against the database ───────────────────────────────────

/** Where one submitted (dog, class) line ended. */
export type RushDisposition = 'entered' | 'waiting' | 'refund_queued';

/**
 * Every disposition of a rush (dog, class) pair, one per line: `D|<dog>|<class>|<disposition>`,
 * then one line per fulfilment: `S|<session>|<completed: t/f>`. Refund-queued means a charged line
 * that got no entry (it waitlisted, was denied or failed at fulfilment) on a session with a
 * queued refund; that is the app's designed race outcome, not a loss.
 */
export const RUSH_LEDGER_SQL = `SELECT 'D|' || e.dog_id || '|' || e.class_id || '|entered'
  FROM public.entries e
 WHERE e.show_id = '${RUSH_SHOW_ID}'::uuid AND ${LIVE_ENTRY} AND e.entry_status <> 'waitlisted'
UNION ALL
SELECT 'D|' || w.dog_id || '|' || w.class_id || '|waiting'
  FROM public.waitlist_entries w JOIN public.classes c ON c.id = w.class_id
 WHERE c.trial_id = '${RUSH_TRIAL_ID}'::uuid AND w.status = 'waiting'
UNION ALL
SELECT 'D|' || l.dog_id || '|' || l.class_id || '|refund_queued'
  FROM public.cart_fulfillment_lines l
 WHERE l.stripe_checkout_session_id IN ${RUSH_SESSIONS}
   AND l.outcome IN ('denied', 'failed')
   AND EXISTS (SELECT 1 FROM public.refund_requests r
                WHERE r.stripe_checkout_session_id = l.stripe_checkout_session_id)
UNION ALL
SELECT 'S|' || f.stripe_checkout_session_id || '|' || (f.completed_at IS NOT NULL)::text
  FROM public.cart_fulfillments f
 WHERE f.show_id = '${RUSH_SHOW_ID}'::uuid;`;

export interface RushDatabaseLedger {
  /** `${dogId}|${classId}` to every disposition found for it. */
  readonly dispositions: ReadonlyMap<string, readonly RushDisposition[]>;
  /** Fulfilment session id to whether it completed. */
  readonly fulfilments: ReadonlyMap<string, boolean>;
}

const DISPOSITIONS: readonly RushDisposition[] = ['entered', 'waiting', 'refund_queued'];

export function rushLineKey(dogId: string, classId: string): string {
  return `${dogId}|${classId}`;
}

export function parseRushLedger(output: string): RushDatabaseLedger {
  const dispositions = new Map<string, RushDisposition[]>();
  const fulfilments = new Map<string, boolean>();
  for (const raw of output.split('\n')) {
    const line = raw.trim();
    if (line === '') continue;
    const parts = line.split('|');
    if (parts[0] === 'D' && parts.length === 4) {
      const disposition = parts[3] as RushDisposition;
      if (!DISPOSITIONS.includes(disposition)) {
        throw new Error(`Rush ledger has an unknown disposition: "${line}".`);
      }
      const key = rushLineKey(parts[1], parts[2]);
      dispositions.set(key, [...(dispositions.get(key) ?? []), disposition]);
    } else if (parts[0] === 'S' && parts.length === 3 && ['true', 'false'].includes(parts[2])) {
      fulfilments.set(parts[1], parts[2] === 'true');
    } else {
      throw new Error(`Rush ledger has an unreadable line: "${line}".`);
    }
  }
  return { dispositions, fulfilments };
}

/** What one exhibitor's browser saw, recorded by the driver. */
export interface RushLedgerEntry {
  readonly exhibitorNumber: number;
  /** Every (dog, class) line the exhibitor submitted at Pay. */
  readonly lines: readonly { readonly dogId: string; readonly classId: string }[];
  /**
   * How the checkout ended in the browser: paid on Stripe (with the session), sent to the waitlist
   * with nothing to pay, or failed before either (no line can be claimed then).
   */
  readonly outcome:
    | { readonly kind: 'paid'; readonly sessionId: string }
    | { readonly kind: 'waitlist_only' }
    | { readonly kind: 'failed'; readonly stage: string };
}

/**
 * Lost: a line the exhibitor paid for or was waitlisted on that has no disposition.
 * Doubled: a line with more than one disposition (entered AND waiting, two entries...).
 * Unsettled: a session the browser saw paid with no completed fulfilment.
 * A failed flow claims nothing, but a disposition for one of its lines is still checked for
 * doubles (the flow may have failed after the server committed).
 */
export function compareRushLedger(
  ledger: readonly RushLedgerEntry[],
  database: RushDatabaseLedger
): string[] {
  const violations: string[] = [];
  for (const entry of ledger) {
    const label = `exhibitor ${entry.exhibitorNumber}`;
    if (entry.outcome.kind === 'paid') {
      const completed = database.fulfilments.get(entry.outcome.sessionId);
      if (completed === undefined) {
        violations.push(`${label}: paid checkout ${entry.outcome.sessionId} has no fulfilment.`);
      } else if (!completed) {
        violations.push(`${label}: paid checkout ${entry.outcome.sessionId} never completed.`);
      }
    }
    for (const line of entry.lines) {
      const found = database.dispositions.get(rushLineKey(line.dogId, line.classId)) ?? [];
      if (found.length > 1) {
        violations.push(
          `${label}: dog ${line.dogId} in class ${line.classId} is ${found.join(' and ')}.`
        );
      } else if (found.length === 0 && entry.outcome.kind !== 'failed') {
        violations.push(`${label}: dog ${line.dogId} in class ${line.classId} was lost.`);
      }
    }
  }
  return violations;
}
