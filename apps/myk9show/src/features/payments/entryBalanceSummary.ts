import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import { mapEntryStatus, mapPaymentStatus } from '@/utils/entryManagementUtils';
import { resolveEffectivePaymentStatus } from '@/utils/effectivePaymentStatus';
import { parseShowDate } from '@/pages/MyEntriesPage/modules/myEntriesStats.helpers';
import { isLastDayPastInZones } from '@/pages/MyEntriesPage/modules/showPastInZones';
import { resolveTrialTimezone } from '@/pages/MyEntriesPage/modules/entryRowTrial';
import { buildFinishPaymentHref } from './finishPaymentHref';
import { getTrialTimezone } from '@/features/registries';
import { getEntryWindowTimezone, type EntryWindowTrial } from '@/utils/entryWindowDate';
import { DEFAULT_SHOW_TIMEZONE, toEntryCloseDay, toEntryCloseTime } from './entryCloseDeadline';
import { getEntryPaymentPrompt } from './entryPaymentPrompt';
// The gate is a PURE predicate, so it is imported from its own module rather
// than the `entries` barrel: a unit test that mocks the barrel's data-access
// functions must not thereby stub out the rule that withholds money.
import {
  isMoneyConfirmed,
  type UserEntriesSource,
} from '@/services/database/entries/userEntriesRead';
import { buildMoneyAttribution, withResolvedMoneyRoots } from '@/features/financial/moneyRoot';

export interface EntryBalanceClassSource {
  id: string;
  deletedAt?: string | null | undefined;
}

export interface EntryBalanceSource {
  id: string;
  showId: string;
  showName?: string | null;
  /** Absent for a show the exhibitor cannot read; such a show is never "past" (MYK9-1147). */
  showDate?: Date | undefined;
  showEndDate?: Date | undefined;
  /**
   * The show's entry-close day as a bare `YYYY-MM-DD` calendar day, or `null`
   * when the show has none. NOT a Date: see `./entryCloseDeadline` for why the
   * day is carried as a string rather than an instant.
   */
  entryCloseDay?: string | null | undefined;
  /** The stored closing clock time (`HH:MM`), merged like `entryCloseDay`; null when none. */
  entryCloseTime?: string | null | undefined;
  /**
   * IANA timezone the show's calendar days are reckoned in. The entry-close
   * guard decides "closed" in this zone, not the viewer's, so the deadline
   * copy must too.
   */
  showTimezone?: string | undefined;
  /**
   * The trial zones this row's order runs in (its classes'), when the caller
   * has them. "The show is over" is reckoned in these, falling back to
   * `showTimezone`, then to the no-zone rule (UTC-12) (MYK9-1607).
   */
  trialZones?: string[] | undefined;
  entryStatus: EntryStatus;
  paymentStatus: PaymentStatus;
  paymentMethod?: string | null | undefined;
  /** Fee in dollars, matching My Entries' loaded entry model. */
  totalFee: number;
  deletedAt?: string | null | undefined;
  showDeletedAt?: string | null | undefined;
  movedFromEntryId?: string | null | undefined;
  classes?: EntryBalanceClassSource[] | undefined;
  /** Set when the move-up source could not be read in this scope. */
  moneyRootUnresolved?: boolean | undefined;
  /** The entry row whose payment must be recovered, when lineage resolved. */
  moneyRootEntryId?: string | undefined;
}

export interface EntryBalanceShowSummary {
  showId: string;
  showName: string;
  /**
   * Entry-close day for this show (`YYYY-MM-DD`), or `null` when unknown.
   * Required rather than optional so a new caller has to decide what it knows
   * instead of silently rendering a balance with no deadline.
   */
  entryCloseDay: string | null;
  /** Closing clock time (`HH:MM`) beside `entryCloseDay`, or null when none is stored. */
  entryCloseTime?: string | null | undefined;
  /** IANA timezone for deciding whether this show's close day has passed. */
  showTimezone: string;
  /** True when this balance belongs to a show whose final day has passed. */
  isPastShow?: boolean;
  amountDueCents: number;
  onlineDueCents: number;
  payAtShowDueCents: number;
  /** Entry-row ids used to match the balance back to the visible dog/class cards. */
  displayEntryIds?: string[] | undefined;
  entryIds: string[];
  paymentHref: string;
}

export type EntryBalanceSummaryKind = 'known' | 'unknown';

/**
 * What every surface renders when the rows behind the money were never
 * confirmed. Zeroed rather than merely flagged, so a surface that forgets to
 * branch shows nothing instead of a wrong number.
 */
export const UNKNOWN_ENTRY_BALANCE_SUMMARY: EntryBalanceSummary = {
  kind: 'unknown',
  currentFeesCents: 0,
  amountDueCents: 0,
  onlineDueCents: 0,
  payAtShowDueCents: 0,
  onlineShowBalances: [],
};

export interface EntryBalanceSummary {
  /**
   * `unknown` means this summary was computed from rows the authoritative
   * server read did not confirm — an offline/timed-out read served from the
   * replicated snapshot, or a snapshot the server no longer agrees with
   * (MYK9-536). Its figures are all ZERO and its `onlineShowBalances` empty:
   * PR #2301 kept the numbers and asked each surface to caption them, and the
   * caption was missed on a third strip two rounds running (MYK9-629). A
   * surface must branch on `kind` BEFORE reading any figure below.
   *
   * Required, not optional: an optional flag is one a new surface can forget,
   * and forgetting it here means quoting an unconfirmed dollar figure.
   */
  kind: EntryBalanceSummaryKind;
  currentFeesCents: number;
  amountDueCents: number;
  onlineDueCents: number;
  payAtShowDueCents: number;
  onlineShowBalances: EntryBalanceShowSummary[];
  /** Shows with at least one entry withheld because its money root was unresolved. */
  unresolvedShowIds?: string[];
}

/**
 * Raw per-class-per-dog row shape returned by `getUserEntries` — the single
 * query both My Shows and My Payments load from. Kept intentionally loose
 * (`Record<string, unknown>` base) since callers only need the fields below;
 * both surfaces cast their query rows to this shape.
 */
export type EntryBalanceRawRow = Record<string, unknown> & {
  id: string;
  show_id?: string | null;
  entry_status?: string | null;
  payment_status?: string | null;
  payment_method?: string | null;
  /** MYK9-1637: server-derived; a succeeded, unrefunded Stripe order paid for this entry. */
  card_paid?: boolean | null;
  entry_fee?: number | null;
  deleted_at?: string | null;
  moved_from_entry_id?: string | null;
  show?: {
    id?: string | null;
    name?: string | null;
    start_date?: string | null;
    end_date?: string | null;
    deleted_at?: string | null;
    entry_close_date?: string | null;
    entry_close_time?: string | null;
    trials?: EntryWindowTrial[] | null;
  } | null;
  registration?: {
    payment_status?: string | null;
  } | null;
  trial?: { timezone?: string | null } | null;
  class?: { trial?: { timezone?: string | null } | null } | null;
};

/**
 * Canonical raw-row → `EntryBalanceSource` mapping (exhibitor-money-clarity).
 * My Shows and My Payments must both derive their amount-due figure from this
 * SAME mapping over the SAME ungrouped per-class rows, or they can disagree
 * whenever a registration-less (secretary/mail-in) order has per-class rows
 * with different `payment_status` values — see
 * `__tests__/crossSurfaceAmountDue.test.ts`. Grouping rows into one order/dog
 * card for *display* (see `groupEntriesByOrder`) is fine, but money math must
 * run on the raw rows, not a lossy "first row wins" grouped summary.
 */
/**
 * The timezone the show's calendar days are reckoned in, matching the
 * entry-close guard.
 *
 * The guard resolves the show's PRIMARY trial — earliest `date`, ties broken by
 * id — and uses its timezone; `getEntryWindowTimezone` is the canonical client
 * implementation of that ordering, so a show with trials in different zones
 * (a supported configuration) picks the same one the server does rather than
 * whichever trial this particular entry happens to be in.
 *
 * Falls back to the entry's own trial when the show's trial list is absent —
 * a partial row from a degraded read path is better served by a nearby
 * timezone than by the bare default.
 */
function resolveShowTimezone(row: EntryBalanceRawRow): string {
  const trials = row.show?.trials;
  if (trials && trials.length > 0) return getEntryWindowTimezone(trials);
  return getTrialTimezone(row.trial ?? row.class?.trial ?? null);
}

function rowTrialZones(row: EntryBalanceRawRow): string[] | undefined {
  const zone = resolveTrialTimezone(row.trial, row.class?.trial);
  return zone ? [zone] : undefined;
}

export function mapEntryRowToBalanceSource(row: EntryBalanceRawRow): EntryBalanceSource {
  const show = row.show;
  // The ORDER's status may not mask this ENTRY's (MYK9-495): `enrollments` is
  // one row per (show, handler) reused by every later submission, so its
  // `paid` says nothing about a row added afterwards. See
  // `@/utils/effectivePaymentStatus` for the full rule. Each side is mapped
  // only when the raw column is actually present, so "no status of its own"
  // stays distinguishable from `pending` and the order can still fill in.
  const paymentStatus =
    resolveEffectivePaymentStatus(
      row.payment_status != null ? mapPaymentStatus(row.payment_status) : null,
      row.registration?.payment_status != null
        ? mapPaymentStatus(row.registration.payment_status)
        : null,
      row.card_paid === true
    ) ?? PaymentStatus.PENDING;

  return {
    id: row.id,
    showId: show?.id ?? row.show_id ?? '',
    showName: show?.name ?? null,
    showDate: parseShowDate(show?.start_date),
    showEndDate: parseShowDate(show?.end_date),
    entryCloseDay: toEntryCloseDay(show?.entry_close_date),
    entryCloseTime: toEntryCloseTime(show?.entry_close_time),
    showTimezone: resolveShowTimezone(row),
    // The zone of the trial THIS row is in, the same resolution My Shows uses,
    // so "the show is over" agrees across both surfaces (MYK9-1607). Unknown
    // stays unset and the show-zone fallback applies.
    trialZones: rowTrialZones(row),
    entryStatus: mapEntryStatus(row.entry_status ?? 'pending'),
    paymentStatus,
    paymentMethod: row.payment_method ?? null,
    totalFee: row.entry_fee ?? 0,
    deletedAt: row.deleted_at ?? null,
    showDeletedAt: show?.deleted_at ?? null,
    movedFromEntryId: row.moved_from_entry_id ?? null,
  };
}

function showLastDay(entry: EntryBalanceSource): Date | undefined {
  return entry.showEndDate ?? entry.showDate;
}

/**
 * The shared trial-zone "show is over" rule (`showPastInZones`), the same one
 * My Shows sections and the Pay-now link use, so a balance never flips to
 * "past" at a different instant than the card beside it (MYK9-1607). Only the
 * instant moves; no amount depends on it.
 */
function isPastShowEntry(entry: EntryBalanceSource, now: Date): boolean {
  const zones = entry.trialZones ?? (entry.showTimezone ? [entry.showTimezone] : []);
  return isLastDayPastInZones(showLastDay(entry), zones, now);
}

/**
 * Whether a row counts toward exhibitor balances at `now`.
 *
 * Exported so callers derive eligibility from the SAME rule the totals use.
 * Re-implementing it (e.g. filtering purely on `paymentStatus === PENDING`)
 * silently includes withdrawn/rejected/past rows the totals exclude, which is
 * how a card ends up offering payment while the page summary says $0 due.
 */
export function isCurrentSummaryEntry(entry: EntryBalanceSource, now: Date): boolean {
  if (isPastShowEntry(entry, now)) return false;
  return isBalanceEligibleEntry(entry);
}

/**
 * A show date limits the current-entry view, not whether an unpaid balance
 * exists. Past unpaid entries remain debt until they are paid or otherwise
 * settled; dropping them made both exhibitor money surfaces claim "paid in
 * full" after the show ended.
 */
function isBalanceEligibleEntry(entry: EntryBalanceSource): boolean {
  return (
    entry.entryStatus === EntryStatus.ACCEPTED ||
    entry.entryStatus === EntryStatus.COMPLETED ||
    entry.entryStatus === EntryStatus.MOVE_UP_REQUESTED ||
    entry.entryStatus === EntryStatus.PENDING
  );
}

function feeCents(feeDollars: number): number {
  return Math.max(0, Math.round(feeDollars * 100));
}

function entryIdsForPayment(entry: EntryBalanceSource): string[] {
  if (entry.moneyRootEntryId && entry.moneyRootEntryId !== entry.id) {
    return [entry.moneyRootEntryId];
  }
  const classEntryIds = entry.classes?.map(cls => cls.id).filter(Boolean) ?? [];
  return classEntryIds.length > 0 ? classEntryIds : [entry.id];
}

function entryIdsForDisplay(entry: EntryBalanceSource): string[] {
  if (entry.moneyRootUnresolved) return [];
  const classEntryIds = entry.classes?.map(cls => cls.id).filter(Boolean) ?? [];
  return classEntryIds.length > 0 ? classEntryIds : [entry.id];
}

export function summarizeEntryBalances(
  entries: EntryBalanceSource[],
  now: Date = new Date()
): EntryBalanceSummary {
  const rootedEntries = withResolvedMoneyRoots(entries, (entry, root) => ({
    ...entry,
    paymentStatus: root.paymentStatus,
    paymentMethod: root.paymentMethod,
    totalFee: root.totalFee,
  }));
  const trustworthyEntries = rootedEntries.filter(entry => !entry.moneyRootUnresolved);
  if (trustworthyEntries.length === 0 && rootedEntries.length > 0) {
    return UNKNOWN_ENTRY_BALANCE_SUMMARY;
  }
  const unresolvedShowIds = [
    ...new Set(
      rootedEntries
        .filter(entry => entry.moneyRootUnresolved)
        .map(entry => entry.showId)
        .filter(Boolean)
    ),
  ];

  const showBalances = new Map<string, Omit<EntryBalanceShowSummary, 'paymentHref'>>();
  let currentFeesCents = 0;
  let amountDueCents = 0;
  let onlineDueCents = 0;
  let payAtShowDueCents = 0;

  for (const entry of trustworthyEntries) {
    if (entry.deletedAt && !entry.showDeletedAt) continue;
    const isCurrentEntry = isCurrentSummaryEntry(entry, now);
    if (!isCurrentEntry && !isBalanceEligibleEntry(entry)) continue;

    const cents = feeCents(entry.totalFee);
    if (isCurrentEntry) currentFeesCents += cents;

    const prompt = getEntryPaymentPrompt({
      paymentMethod: entry.paymentMethod,
      paymentStatus: entry.paymentStatus,
      totalFee: entry.totalFee,
    });
    if (prompt.kind === 'none') continue;

    amountDueCents += cents;

    if (prompt.kind === 'pay-at-show') {
      payAtShowDueCents += cents;
      continue;
    }

    onlineDueCents += cents;
    const showId = entry.showId;
    if (!showId) continue;

    const existing = showBalances.get(showId) ?? {
      showId,
      showName: entry.showName || 'This show',
      entryCloseDay: entry.entryCloseDay ?? null,
      entryCloseTime: entry.entryCloseTime ?? null,
      showTimezone: entry.showTimezone || DEFAULT_SHOW_TIMEZONE,
      isPastShow: isPastShowEntry(entry, now),
      amountDueCents: 0,
      onlineDueCents: 0,
      payAtShowDueCents: 0,
      displayEntryIds: [],
      entryIds: [],
    };
    existing.amountDueCents += cents;
    existing.onlineDueCents += cents;
    // Every row for a show shares one close day, but rows can reach here from
    // paths that resolved the show join and paths that did not. First known
    // day wins so one relation-less row cannot erase a deadline the others
    // carry.
    existing.entryCloseDay = existing.entryCloseDay ?? entry.entryCloseDay ?? null;
    existing.entryCloseTime = existing.entryCloseTime ?? entry.entryCloseTime ?? null;
    // Over only once EVERY row's zone is past the last day (rows can run in
    // different trial zones), so the first-rolled zone cannot close it early.
    existing.isPastShow = (existing.isPastShow ?? false) && isPastShowEntry(entry, now);
    existing.displayEntryIds = existing.displayEntryIds ?? [];
    existing.displayEntryIds.push(...entryIdsForDisplay(entry));
    existing.entryIds.push(...entryIdsForPayment(entry));
    showBalances.set(showId, existing);
  }

  const onlineShowBalances = [...showBalances.values()]
    .map(show => ({
      ...show,
      displayEntryIds: [...new Set(show.displayEntryIds)],
      entryIds: [...new Set(show.entryIds)],
      paymentHref: buildFinishPaymentHref(show.showId, [...new Set(show.entryIds)]),
    }))
    .sort((a, b) => a.showName.localeCompare(b.showName));

  return {
    kind: 'known',
    currentFeesCents,
    amountDueCents,
    onlineDueCents,
    payAtShowDueCents,
    onlineShowBalances,
    ...(unresolvedShowIds.length > 0 ? { unresolvedShowIds } : {}),
  };
}

/**
 * A removed move-up destination leaves its source row marked `moved` even
 * though that source is the only remaining money row. Treat that orphan as
 * current so its fee remains visible; valid move-up chains still resolve to
 * the live destination and never enter this set.
 */
export function normalizeOrphanedMoveUpEntries(
  entries: EntryBalanceSource[]
): EntryBalanceSource[] {
  const orphanedIds = new Set(
    buildMoneyAttribution(entries.filter(entry => !entry.deletedAt))
      .unresolved.filter(issue => issue.problem === 'orphaned-supersession')
      .map(issue => issue.entryId)
  );
  if (orphanedIds.size === 0) return entries;
  return entries.map(entry =>
    orphanedIds.has(entry.id) ? { ...entry, entryStatus: EntryStatus.ACCEPTED } : entry
  );
}

/**
 * The account-level entry point: summarize these rows, or refuse to, from the
 * one rule. Every `getUserEntries` consumer that renders money calls THIS, not
 * `summarizeEntryBalances` — see `isMoneyConfirmed`.
 */
export function summarizeEntryBalancesFromSource(
  entries: EntryBalanceSource[],
  source: UserEntriesSource,
  now: Date = new Date()
): EntryBalanceSummary {
  if (!isMoneyConfirmed(source)) return UNKNOWN_ENTRY_BALANCE_SUMMARY;
  const normalizedEntries = normalizeOrphanedMoveUpEntries(entries);
  const rootedEntries = withResolvedMoneyRoots(
    normalizedEntries,
    (entry, root) => ({
      ...entry,
      paymentStatus: root.paymentStatus,
      paymentMethod: root.paymentMethod,
      totalFee: root.totalFee,
    }),
    entry => !entry.deletedAt
  );
  const hasUnresolvedRoot = rootedEntries.some(
    entry => !entry.deletedAt && entry.moneyRootUnresolved
  );
  const summary = summarizeEntryBalances(
    rootedEntries.filter(entry => !entry.moneyRootUnresolved),
    now
  );
  if (hasUnresolvedRoot) {
    return UNKNOWN_ENTRY_BALANCE_SUMMARY;
  }
  return summary;
}

export function buildEntryBalanceRecoveryHref(summary: EntryBalanceSummary): string {
  if (
    summary.onlineShowBalances.length === 1 &&
    !summary.onlineShowBalances[0].isPastShow &&
    summary.onlineDueCents === summary.amountDueCents &&
    summary.payAtShowDueCents === 0
  ) {
    return summary.onlineShowBalances[0].paymentHref;
  }
  // `due=1` is a provenance marker, not a view mode: My Payments renders the
  // amount-due card first in every state, so arriving with money owed already
  // lands on it and there is nothing for the page to read. Kept because it
  // distinguishes "sent here because you owe" from a plain nav click; don't
  // add a searchParams branch on the page to "honor" it.
  if (summary.amountDueCents > 0) return '/exhibitor/payments?due=1';
  return '/exhibitor/entries';
}
