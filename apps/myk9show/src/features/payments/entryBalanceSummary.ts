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
import { isRecoverableEntryStatus } from './cartEntryStatuses';
import { isOpenWaitlistOfferEntry } from '@/services/entryDisplay/entryDisplaySelectors';
import {
  feeCents,
  formDueByEntryId,
  isBalanceEligibleEntry,
  normalizeOrphanedMoveUpEntries,
  type FormDueShare,
} from './formDue';
// The gate is a PURE predicate, so it is imported from its own module rather
// than the `entries` barrel: a unit test that mocks the barrel's data-access
// functions must not thereby stub out the rule that withholds money.
import {
  isMoneyConfirmed,
  type UserEntriesSource,
} from '@/services/database/entries/userEntriesRead';
import { withResolvedMoneyRoots } from '@/features/financial/moneyRoot';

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
  /** The entry form (`enrollments` row) this entry is on. */
  formId?: string | null | undefined;
  /** What that form still owes; null or absent when this viewer did not place it (MYK9-3760). */
  formDueCents?: number | null | undefined;
  /** The viewer only handles this dog, on a form someone else placed: the fee is not their debt. */
  owedByOther?: boolean | undefined;
  /** The online cart would take this row (`cartTakesRow`). Read only for a part-paid form. */
  cartTakes?: boolean | undefined;
  /** An open wait-list offer, which My Shows keeps on a card of its own. */
  isOpenOffer?: boolean | undefined;
  /** This row's share of a part-paid form's balance (`formDueByEntryId`); absent = its own fee. */
  formDue?: FormDueShare | undefined;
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
  /** Cart link, or null when no set of classes adds up to the balance (pay the secretary). */
  paymentHref: string | null;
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
  registration_id?: string | null;
  /** `applyFormBalanceRule`: the viewer only handles this dog, on someone else's form. */
  owed_by_other?: boolean;
  registration?: {
    payment_status?: string | null;
    /** `applyFormBalanceRule`: the form's balance, for the person who placed it only. */
    form_due_cents?: number | null;
    /** `applyFormBalanceRule`: the viewer placed the form AND owns or co-owns this dog. */
    payer_owns_dog?: boolean;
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

/** The rows `findRecoverableEntries` (cartStore.recovery) returns. */
function cartTakesRow(row: EntryBalanceRawRow): boolean {
  return (
    row.payment_status === 'pending' &&
    isRecoverableEntryStatus(row.entry_status) &&
    row.registration?.payer_owns_dog === true
  );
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
    cartTakes: cartTakesRow(row),
    isOpenOffer: isOpenWaitlistOfferEntry(row.entry_status),
    formId: row.registration_id ?? null,
    formDueCents: row.registration?.form_due_cents ?? null,
    owedByOther: row.owed_by_other === true,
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
  const noCartShowIds = new Set<string>();
  let currentFeesCents = 0;
  let amountDueCents = 0;
  let onlineDueCents = 0;
  let payAtShowDueCents = 0;

  for (const entry of trustworthyEntries) {
    if (entry.formDue?.owedByOther) continue;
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

    const dueCents = entry.formDue?.dueCents ?? cents;
    amountDueCents += dueCents;

    if (prompt.kind === 'pay-at-show') {
      payAtShowDueCents += dueCents;
      continue;
    }

    onlineDueCents += dueCents;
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
    existing.amountDueCents += dueCents;
    existing.onlineDueCents += dueCents;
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
    if (entry.formDue?.noCart) noCartShowIds.add(showId);
    else if (dueCents > 0) existing.entryIds.push(...entryIdsForPayment(entry));
    showBalances.set(showId, existing);
  }

  const onlineShowBalances = [...showBalances.values()]
    // A form whose own money covers its pending classes has nothing to pay.
    .filter(show => show.onlineDueCents > 0)
    .map(show => {
      const entryIds = noCartShowIds.has(show.showId) ? [] : [...new Set(show.entryIds)];
      return {
        ...show,
        displayEntryIds: [...new Set(show.displayEntryIds)],
        entryIds,
        paymentHref: entryIds.length > 0 ? buildFinishPaymentHref(show.showId, entryIds) : null,
      };
    })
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
  const formDues = formDueByEntryId(entries);
  const normalizedEntries = normalizeOrphanedMoveUpEntries(entries).map(entry => ({
    ...entry,
    formDue: formDues.get(entry.id),
  }));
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
