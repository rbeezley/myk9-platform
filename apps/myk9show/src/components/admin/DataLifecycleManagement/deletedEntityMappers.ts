/**
 * Row mappers for the Deleted Items (trash) tab: raw query rows in, the one
 * DeletedEntity shape the section list renders out.
 */

import { formatPlacement } from '@/components/classes/ClassResultsTable/utils';
import type { RestoreDogResult } from '@/services/database/dogs';
import { formatDeleter, loadRowLookups, type DeletedRowLookups } from './deletedEntityLookups';

export { formatDeleter };
import type { DeletedEntity } from './types';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = any;

/** Who deleted a row, from the id-to-name lookup. Null when `deleted_by` was never
 *  recorded (common for shows): the row then says nothing about who. */
const deleterOf = (row: Row, lk?: DeletedRowLookups): string | null =>
  (row.deleted_by ? lk?.deleters.get(row.deleted_by) : undefined) ?? null;

/** A date-only string ("2026-10-31") as "Oct 31, 2026", without a timezone shift. */
const formatDateOnly = (value: unknown): string | null => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(value)) return null;
  return new Date(`${value.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
};

/** Club and show date: what tells five shows of one name apart. */
export const mapShow = (row: Row, lk?: DeletedRowLookups): DeletedEntity => {
  const club = row.club_id ? lk?.clubs.get(row.club_id) : undefined;
  const date = formatDateOnly(row.start_date);
  const context = [club, date].filter(Boolean).join(' · ');
  return {
    id: row.id,
    name: row.name || 'Unnamed Show',
    context: context || undefined,
    deleted_at: row.deleted_at,
    deleted_by_email: deleterOf(row, lk),
  };
};

export const mapTrial = (row: Row, lk?: DeletedRowLookups): DeletedEntity => ({
  id: row.id,
  name: row.name || 'Unnamed Trial',
  // A deleted parent show comes back from the direct join as null: fall back to the recovered lookup.
  context: row.show?.name ? `Show: ${row.show.name}` : placeContext(lk, { showId: row.show_id }),
  deleted_at: row.deleted_at,
  deleted_by_email: deleterOf(row, lk),
});

/** "Club: A · Show: B · Trial: C", whatever of it could be found. The ids walk up the
 *  parents (trial to show to club), so a deleted parent still names its place. */
const placeContext = (
  lk: DeletedRowLookups | undefined,
  ids: { trialId?: unknown; showId?: unknown }
): string | undefined => {
  const trial = typeof ids.trialId === 'string' ? lk?.trials.get(ids.trialId) : undefined;
  const showId = typeof ids.showId === 'string' ? ids.showId : trial?.parentId;
  const show = showId ? lk?.shows.get(showId) : undefined;
  const club = show?.parentId ? lk?.clubs.get(show.parentId) : undefined;
  const parts = [
    club && `Club: ${club}`,
    show && `Show: ${show.name}`,
    trial && `Trial: ${trial.name}`,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : undefined;
};

export const mapClass = (row: Row, lk?: DeletedRowLookups): DeletedEntity => ({
  id: row.id,
  name: row.name || 'Unnamed Class',
  context:
    placeContext(lk, { trialId: row.trial_id }) ??
    (row.trial?.name ? `Trial: ${row.trial.name}` : undefined),
  deleted_at: row.deleted_at,
  deleted_by_email: deleterOf(row, lk),
});

export const mapEntry = (row: Row, lk?: DeletedRowLookups): DeletedEntity => {
  const className = row.class?.name ?? lk?.classes.get(row.class_id)?.name ?? 'Unknown Class';
  return {
    id: row.id,
    name: `${row.dog?.call_name ?? row.dog?.name ?? 'Unknown Dog'} → ${className}`,
    // An entry with no trial or show id still finds its place through its class.
    context: placeContext(lk, {
      trialId: row.trial_id ?? lk?.classes.get(row.class_id)?.parentId,
      showId: row.show_id,
    }),
    deleted_at: row.deleted_at,
    deleted_by_email: deleterOf(row, lk),
  };
};

const stringList = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string' && v !== '') : [];

const asAmount = (value: unknown): number | null => {
  const n = typeof value === 'string' ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
};

const dollars = (n: number) => `$${n.toFixed(2)}`;

/**
 * One recorded payment, as the entry row held it at delete time: "pi_x: $35.00
 * paid", "pi_x: $35.00 paid, $10.00 refunded", "pi_x: $35.00 paid, refunded in
 * full". A statement of what was recorded, never of what is owed (MYK9-608).
 */
export function describeRecordedPayment(payment: unknown): string | null {
  if (payment === null || typeof payment !== 'object' || Array.isArray(payment)) return null;
  const p = payment as Record<string, unknown>;
  const intent = typeof p.stripe_payment_intent_id === 'string' ? p.stripe_payment_intent_id : '';
  if (!intent) return null;

  const status = typeof p.payment_status === 'string' ? p.payment_status : null;
  const fee = asAmount(p.entry_fee);
  const refunded = asAmount(p.refund_amount);

  if (status !== 'paid' && status !== 'refunded') {
    return `${intent}: ${fee !== null ? `${dollars(fee)}, ` : ''}status ${status ?? 'not recorded'}`;
  }
  const parts = [fee !== null ? `${dollars(fee)} paid` : 'paid (fee not recorded)'];
  if (refunded !== null && refunded > 0) {
    parts.push(
      fee !== null && refunded === fee ? 'refunded in full' : `${dollars(refunded)} refunded`
    );
  } else if (status === 'refunded') {
    parts.push('marked refunded, no amount recorded');
  }
  return `${intent}: ${parts.join(', ')}`;
}

/**
 * The facts `get_deleted_dogs()` carries for a FORCE-deleted dog (MYK9-608):
 * who overrode the paid/scored guard, which entries went with the dog, and
 * every entry's payment exactly as recorded at delete time. An ordinary delete
 * has no audit object and no lines.
 *
 * DECISION: facts, not a verdict. Nothing here decides what is still owed — a
 * full and a partial in-app refund both read payment_status 'refunded', and the
 * one netting rule lives in payoutCalc. The admin reads the recorded amounts.
 *
 * INTENT: the recovery line says restore-then-refund-in-myK9, and never the
 * Stripe dashboard. A dashboard refund writes no refund_amount, so the club is
 * still paid out in full — the same warning ForceDeleteOverride gives.
 */
export function describeForceDeleteAudit(audit: unknown): string[] | undefined {
  if (audit === null || typeof audit !== 'object' || Array.isArray(audit)) return undefined;
  const a = audit as Record<string, unknown>;
  const actor = typeof a.actor_name === 'string' && a.actor_name.trim() ? a.actor_name : 'an admin';
  const entryIds = stringList(a.entry_ids);
  const payments = (Array.isArray(a.payments) ? a.payments : [])
    .map(describeRecordedPayment)
    .filter((line): line is string => line !== null);

  const lines = [
    `Force-deleted over the paid/scored guard by ${actor}. The override issued no refund.`,
  ];
  if (entryIds.length > 0) {
    lines.push(`Entries removed (${entryIds.length}): ${entryIds.join(', ')}`);
  }
  if (payments.length > 0) {
    lines.push(`Payments recorded at delete: ${payments.join('; ')}.`);
    lines.push(
      'To refund, restore the dog, then refund in myK9 as needed — never in the Stripe dashboard.'
    );
  }
  return lines;
}

export const mapDog = (row: Row): DeletedEntity => ({
  id: row.id,
  name: row.name || 'Unnamed Dog',
  context: row.breed,
  deleted_at: row.deleted_at,
  deleted_by_email: formatDeleter(row.deleted_by_name, row.deleted_by_email),
  details: describeForceDeleteAudit(row.force_delete_audit),
});

export const mapClub = (row: Row, lk?: DeletedRowLookups): DeletedEntity => ({
  id: row.id,
  name: row.name || 'Unnamed Club',
  deleted_at: row.deleted_at,
  deleted_by_email: deleterOf(row, lk),
});

export const mapPerson = (row: Row, lk?: DeletedRowLookups): DeletedEntity => ({
  id: row.id,
  name: `${row.first_name ?? ''} ${row.last_name ?? ''}`.trim() || 'Unnamed Person',
  context: row.email,
  deleted_at: row.deleted_at,
  deleted_by_email: deleterOf(row, lk),
});

/**
 * The warning to show after a dog restore that could not give every
 * placement back (MYK9-607), or null when there is nothing to say.
 */
export function describeRestoreDog(result: unknown): string | null {
  const data = (result as { data?: RestoreDogResult | null } | null | undefined)?.data;
  const skipped = data?.placementsSkipped ?? [];
  if (skipped.length === 0) return null;

  const list = skipped
    .map(s => `${formatPlacement(s.finalPlacement)} in ${s.className ?? 'a class'}`)
    .join('; ');
  const one = skipped.length === 1;
  return (
    `Dog restored, but ${one ? 'one placement was' : `${skipped.length} placements were`} not ` +
    `given back because another dog now holds ${one ? 'it' : 'them'}: ${list}. ` +
    `Ask the secretary to re-check ${one ? 'that class' : 'those classes'}.`
  );
}

/**
 * The notice after a club restore (MYK9-1388). Deleting a club switches off every role in it,
 * and restoring it gives none of them back (the same rule as restoring a person), so the admin
 * has to know to appoint people again.
 */
export function describeRestoreClub(): string {
  return (
    'Club restored. Deleting it switched off everyone’s roles in this club, and restoring ' +
    'does not switch them back on. Give its club admins their role again in User Management, ' +
    'then they can appoint secretaries from the club’s Members page.'
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type QueryFn = () => Promise<{ data: any[]; error: any } | any>;

/** A list read that failed. Thrown, never returned as an empty list, so the page can
 *  say "could not load" instead of "none found". */
export class DeletedListReadError extends Error {}

/** Some query fns return { data, error }, others the raw Supabase response,
 *  which has the same shape. Names (club, deleter) are looked up best-effort. */
export const fetchAndMap = async (
  queryFn: QueryFn,
  mapper: (row: Row, lookups?: DeletedRowLookups) => DeletedEntity
): Promise<DeletedEntity[]> => {
  const result = await queryFn();
  if (result?.error) {
    throw new DeletedListReadError(result.error.message ?? 'Deleted list could not be read');
  }
  const rows = result?.data ?? [];
  const lookups = await loadRowLookups(rows);
  return rows.map((row: Row) => mapper(row, lookups));
};
