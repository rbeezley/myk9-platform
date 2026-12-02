/**
 * MYK9-1009: the pure rules behind the AKC marked catalog (Scent Work
 * Regulations Ch.3 §36-37) -- result codes, the class header counts, and the
 * owner / handler fields the mapper projects onto `ReportEntry`.
 *
 * Kept out of the component so the counts can be asserted without rendering,
 * and out of `reportDataMapping.ts`, which sits at the file-length ceiling.
 */
import { handlerNameMatchesPerson } from '@/features/registries/handlerIdentity';
import { isExpectedEntry } from '@/features/_shared/entryAccounting';
import { formatReportDate } from './reportUtils';
import type { ReportDbEntry, ReportEntry } from './types';

type OwnerLike = NonNullable<NonNullable<ReportDbEntry['dog']>['owner']>;

function normalized(value: string | null | undefined): string {
  return value?.trim().toLowerCase() ?? '';
}

function joinNonBlank(parts: ReadonlyArray<string | null | undefined>, separator: string): string {
  return parts
    .map(part => part?.trim() ?? '')
    .filter(Boolean)
    .join(separator);
}

/** "123 Main St, Austin, TX 78701" from whatever parts are known; '' when none are. */
export function formatOwnerAddress(owner: OwnerLike | null | undefined): string {
  if (!owner) return '';
  const region = joinNonBlank([owner.state, owner.zip_code], ' ');
  return joinNonBlank([owner.street_address, owner.city, region], ', ');
}

/** The dog owner's full name, or '' when the owner row was not read. */
export function formatOwnerName(owner: OwnerLike | null | undefined): string {
  return joinNonBlank([owner?.first_name, owner?.last_name], ' ');
}

/**
 * Does the entry name a handler other than the owner?
 *
 * `source === 'owner'` means the projection itself fell back to the owner, so
 * the two are the same person. Otherwise the printed handler name is compared
 * with the owner's name the way every other paperwork path does
 * (`handlerNameMatchesPerson`), so "Smith, Jane" and "jane smith" are one
 * person. A handler that cannot be named at all is not "different": the catalog
 * prints no handler rather than a placeholder.
 */
export function handlerDiffersFromOwner(input: {
  handlerName: string | null;
  source: string;
  owner: OwnerLike | null | undefined;
}): boolean {
  const name = input.handlerName?.trim() ?? '';
  if (!name || input.source === 'owner' || input.source === 'unknown') return false;
  return !handlerNameMatchesPerson(name, input.owner);
}

/** `YYYY-MM-DD` to the printed `M/D/YYYY`; '' for a missing or malformed date. */
export function formatCatalogDate(isoDate: string | null | undefined): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}/.test(isoDate)) return '';
  return formatReportDate(isoDate.slice(0, 10));
}

export const CATALOG_RESULT = {
  QUALIFIED: 'Q',
  NOT_QUALIFIED: 'NQ',
  ABSENT: 'ABS',
  EXCUSED: 'EXC',
  DISQUALIFIED: 'DQ',
  /** Withdrawn, dog in season (AKC glossary "Withdrawn Entry"). */
  WITHDRAWN_IN_SEASON: 'AIS',
  /** Withdrawn, judge change. */
  WITHDRAWN_JUDGE_CHANGE: 'AJC',
  /**
   * Withdrawn with no reason code, recorded as a scoring result
   * (`result_status = 'withdrawn'`). A bare `entry_status = 'withdrawn'` with no code is a
   * declined entry and is not listed at all (see `isDeclined`).
   */
  WITHDRAWN: 'WD',
  /** Pulled / scratched: entered, did not run, and is not a withdrawal. */
  PULLED: 'Pulled',
} as const;

/** Results that mean the dog ran: time and faults print, and it counts as competing. */
export const CATALOG_RAN_RESULTS: ReadonlySet<string> = new Set([
  CATALOG_RESULT.QUALIFIED,
  CATALOG_RESULT.NOT_QUALIFIED,
  CATALOG_RESULT.EXCUSED,
  CATALOG_RESULT.DISQUALIFIED,
]);

/**
 * Withdrawn by entry status, or by a scoring result: the scoring editor records
 * `result_status: 'withdrawn'` without touching `entry_status`.
 */
function isWithdrawn(entry: Pick<ReportEntry, 'entryStatus' | 'resultText'>): boolean {
  return (
    normalized(entry.entryStatus) === 'withdrawn' || normalized(entry.resultText) === 'withdrawn'
  );
}

/**
 * The stored placement as a number. Replication hands placements over as
 * strings ('10000'), so comparing the raw value to a number silently misses.
 */
function placementNumber(entry: Pick<ReportEntry, 'finalPlacement'>): number | null {
  const value = Number(entry.finalPlacement);
  return entry.finalPlacement == null || Number.isNaN(value) ? null : value;
}

/**
 * A DECLINED entry: `rejectEntry` stores `entry_status = 'withdrawn'` with no
 * `withdrawal_reason_code`, whereas every real withdrawal (MYK9-632) carries
 * `in_season` or `judge_change`. As far as the organization goes a declined dog
 * never entered (owner ruling), so it is not listed and not counted. A withdrawal
 * recorded as a scoring result (`result_status = 'withdrawn'`) is a real one.
 */
function isDeclined(
  entry: Pick<ReportEntry, 'entryStatus' | 'withdrawalReasonCode' | 'resultText'>
): boolean {
  return (
    normalized(entry.entryStatus) === 'withdrawn' &&
    !entry.withdrawalReasonCode &&
    normalized(entry.resultText) !== 'withdrawn'
  );
}

/**
 * Rows that were never a dog in this class: moved-up source rows, not-accepted
 * rows, declined entries, and entries awaiting a registration number (not listed
 * until the number exists).
 */
function isNeverInClass(
  entry: Pick<
    ReportEntry,
    'entryStatus' | 'withdrawalReasonCode' | 'resultText' | 'awaitingRegistrationNumber'
  >
): boolean {
  const status = normalized(entry.entryStatus);
  return (
    status === 'moved' ||
    status === 'not_accepted' ||
    isDeclined(entry) ||
    // MYK9-1162: a held entry keeps its capacity place but is never listed.
    entry.awaitingRegistrationNumber === true
  );
}

export type CatalogRemoval = 'withdrawn' | 'absent' | 'pulled';

export interface CatalogEntryState {
  /** On the catalog at all: false for a declined, moved-up, not-accepted or held entry. */
  listed: boolean;
  /**
   * Why a listed dog did not compete, by the check-in sheet's precedence (`sheetEntryState`):
   * withdrawn, then absent, then pulled. A removal wins over any result the dog was given before.
   */
  removal: CatalogRemoval | null;
  /** Listed and not removed: the only dogs whose result, time, faults and placement print. */
  competed: boolean;
}

/**
 * MYK9-2684: the ONE classifier every catalog reads (Show Catalog, both Result Catalog layouts).
 * No catalog tests entry statuses itself; a new rule is added here and reaches all of them.
 */
export function catalogEntryState(entry: ReportEntry): CatalogEntryState {
  if (isNeverInClass(entry)) return { listed: false, removal: null, competed: false };
  const status = normalized(entry.entryStatus);
  const result = normalized(entry.resultText);
  const removal: CatalogRemoval | null = isWithdrawn(entry)
    ? 'withdrawn'
    : status === 'absent' || result === 'absent'
      ? 'absent'
      : status === 'scratched' || normalized(entry.checkInStatus) === 'pulled'
        ? 'pulled'
        : null;
  return { listed: true, removal, competed: removal === null };
}

/** The word the Show Catalog and non-AKC Result Catalog mark a removed dog with, or `null`. */
export function catalogRemovalMark(entry: ReportEntry): 'Withdrawn' | 'Pulled' | null {
  const { removal } = catalogEntryState(entry);
  if (removal === 'withdrawn') return 'Withdrawn';
  return removal === 'pulled' ? 'Pulled' : null;
}

/** Rows in their order with removed (withdrawn or pulled) dogs moved to the bottom. */
export function withRemovedLast<T extends ReportEntry>(entries: readonly T[]): T[] {
  const kept = entries.filter(entry => !catalogRemovalMark(entry));
  return [...kept, ...entries.filter(entry => catalogRemovalMark(entry))];
}

/** The code the marked catalog prints in the Result column ('' while unscored). */
export function resolveCatalogResult(entry: ReportEntry): string {
  const { removal } = catalogEntryState(entry);
  if (removal === 'withdrawn') {
    if (entry.withdrawalReasonCode === 'in_season') return CATALOG_RESULT.WITHDRAWN_IN_SEASON;
    if (entry.withdrawalReasonCode === 'judge_change') return CATALOG_RESULT.WITHDRAWN_JUDGE_CHANGE;
    return CATALOG_RESULT.WITHDRAWN;
  }
  if (removal === 'absent') return CATALOG_RESULT.ABSENT;
  if (removal === 'pulled') return CATALOG_RESULT.PULLED;
  const result = normalized(entry.resultText);
  if (result === 'q' || result === 'qualified') return CATALOG_RESULT.QUALIFIED;
  if (result === 'nq') return CATALOG_RESULT.NOT_QUALIFIED;
  // MYK9-1011: a DQ is stored as `result_status = 'disqualified'`. 'dq' and the 10000
  // placement are the pre-existing markers (the scoring function's old sentinel
  // codes, still read by getPlacementText), kept so an imported or older row that
  // carries one still prints DQ rather than falling through to blank.
  if (result === 'disqualified' || result === 'dq' || placementNumber(entry) === 10000) {
    return CATALOG_RESULT.DISQUALIFIED;
  }
  if (result === 'excused') return CATALOG_RESULT.EXCUSED;
  return '';
}

export interface CatalogClassCounts {
  /** Entries at closing, less withdrawn. */
  entries: number;
  /** Dogs that actually came to the ring. */
  competing: number;
  /** Competing dogs with a qualifying score. */
  qualifying: number;
  withdrawn: number;
}

/**
 * The four numbers AKC Ch.3 §36 requires at the head of each class.
 *
 *  - withdrawn:  a real withdrawal: `entry_status = 'withdrawn'` carrying one of the
 *    two recognised reason codes, or a withdrawal recorded as a scoring result.
 *    A pull / scratch is NOT a withdrawal (owner ruling 2026-09-17), and a
 *    DECLINED entry (`withdrawn` with no reason code, from `rejectEntry`) is not
 *    an entry at all: it is excluded from every count and from the listing.
 *  - entries:    every row that was a dog in this class, less the withdrawn
 *    ones. A dog that was pulled or marked absent was still entered, so it
 *    stays; only moved-up source rows, not-accepted rows, declined entries
 *    (never a dog in this class) and entries awaiting a registration number
 *    (MYK9-1162, not listed until the number exists) are left out. `isOnClassRunList` is deliberately not used here:
 *    it also drops scratched and absent dogs, which would understate entries.
 *  - competing:  dogs that actually ran: still expected to run (`isExpectedEntry`)
 *    and carrying a run result (Q / NQ / EXC / DQ). An eligible dog that has not
 *    run yet is not counted, so a catalog printed mid-class never overstates it.
 *  - qualifying: competing dogs whose result prints as Q.
 */
export function countCatalogClass(entries: readonly ReportEntry[]): CatalogClassCounts {
  const inClass = entries.filter(entry => !isNeverInClass(entry));
  const withdrawn = inClass.filter(isWithdrawn).length;
  const competingEntries = inClass.filter(
    entry =>
      isExpectedEntry({
        entryStatus: entry.entryStatus,
        checkInStatus: entry.checkInStatus ?? undefined,
      }) &&
      !isWithdrawn(entry) &&
      CATALOG_RAN_RESULTS.has(resolveCatalogResult(entry))
  );
  return {
    entries: inClass.length - withdrawn,
    competing: competingEntries.length,
    qualifying: competingEntries.filter(
      entry => resolveCatalogResult(entry) === CATALOG_RESULT.QUALIFIED
    ).length,
    withdrawn,
  };
}

/** Rows the catalog lists: every dog that was in the class (see `countCatalogClass`). */
export function catalogRows(entries: readonly ReportEntry[]): ReportEntry[] {
  return entries.filter(entry => !isNeverInClass(entry));
}

/** Placement 1-4 as printed; anything else (including sentinel codes) prints blank. */
export function catalogPlacement(entry: ReportEntry): string {
  // A removed dog (withdrawn, absent or pulled) keeps no placement it was given before.
  if (catalogEntryState(entry).removal) return '';
  const placement = placementNumber(entry);
  return placement != null && placement >= 1 && placement <= 4 ? String(placement) : '';
}

/**
 * Fields the marked catalog adds to a `ReportEntry`, projected from the hydrated
 * database entry. `registeredName` comes from the caller because it needs the
 * trial's registry, which this module does not know.
 */
export function mapCatalogEntryFields(
  e: ReportDbEntry,
  handler: { name: string | null; source: string },
  registeredName: string | null
): Partial<ReportEntry> {
  const owner = e.dog?.owner;
  const ownerName = formatOwnerName(owner);
  const ownerAddress = formatOwnerAddress(owner);
  return {
    ...(registeredName ? { registeredName } : {}),
    ...(e.dog?.date_of_birth ? { dateOfBirth: e.dog.date_of_birth } : {}),
    ...(ownerName ? { ownerName } : {}),
    ...(ownerAddress ? { ownerAddress } : {}),
    // `street_address` is only ever present on a row the hydration read (the replica
    // owner carries an id and null names), so its presence means "read".
    ...(owner && owner.street_address !== undefined && !ownerAddress
      ? { ownerAddressMissing: true }
      : {}),
    ...(handlerDiffersFromOwner({ handlerName: handler.name, source: handler.source, owner })
      ? { handlerDiffersFromOwner: true }
      : {}),
    ...(e.withdrawal_reason_code ? { withdrawalReasonCode: e.withdrawal_reason_code } : {}),
    ...(e.disqualification_reason ? { resultReason: e.disqualification_reason } : {}),
  };
}
