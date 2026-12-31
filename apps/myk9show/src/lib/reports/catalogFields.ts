/**
 * MYK9-1009: the pure rules behind the AKC marked catalog (Scent Work
 * Regulations Ch.3 §36-37) -- result codes, the class header counts, and the
 * owner / handler fields the mapper projects onto `ReportEntry`.
 *
 * Kept out of the component so the counts can be asserted without rendering,
 * and out of `reportDataMapping.ts`, which sits at the file-length ceiling.
 */
import { handlerNameMatchesPerson } from '@/features/registries/handlerIdentity';
import { formatReportDate } from './reportUtils';
import { listedReportEntries, reportEntryOutcome, tallyReportEntries } from './akcReportAccounting';
import type { ReportDbEntry, ReportEntry } from './types';

type OwnerLike = NonNullable<NonNullable<ReportDbEntry['dog']>['owner']>;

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
   * Withdrawn with no reason code: a scoring-result withdrawal, a bare
   * `entry_status = 'withdrawn'`, or a scratched / pulled dog. The AKC XML
   * reports all of these as withdrawn (WHLD).
   */
  WITHDRAWN: 'WD',
} as const;

/** Results that mean the dog ran: time and faults print, and it counts as competing. */
export const CATALOG_RAN_RESULTS: ReadonlySet<string> = new Set([
  CATALOG_RESULT.QUALIFIED,
  CATALOG_RESULT.NOT_QUALIFIED,
  CATALOG_RESULT.EXCUSED,
  CATALOG_RESULT.DISQUALIFIED,
]);

/**
 * The stored placement as a number. Replication hands placements over as
 * strings ('10000'), so comparing the raw value to a number silently misses.
 */
function placementNumber(entry: Pick<ReportEntry, 'finalPlacement'>): number | null {
  const value = Number(entry.finalPlacement);
  return entry.finalPlacement == null || Number.isNaN(value) ? null : value;
}

/**
 * The code the marked catalog prints in the Result column ('' while unscored).
 * Read from the AKC XML's own classification (`akcReportAccounting`), so a dog
 * the XML reports as withdrawn (a withdrawal, a scratch / pull) or absent is
 * marked so here, never left reading "pending" (MYK9-2719).
 */
export function resolveCatalogResult(entry: ReportEntry): string {
  switch (reportEntryOutcome(entry)) {
    case 'withdrawn':
      if (entry.withdrawalReasonCode === 'in_season') return CATALOG_RESULT.WITHDRAWN_IN_SEASON;
      if (entry.withdrawalReasonCode === 'judge_change') {
        return CATALOG_RESULT.WITHDRAWN_JUDGE_CHANGE;
      }
      return CATALOG_RESULT.WITHDRAWN;
    case 'absent':
      return CATALOG_RESULT.ABSENT;
    case 'excused':
      return CATALOG_RESULT.EXCUSED;
    case 'disqualified':
      return CATALOG_RESULT.DISQUALIFIED;
    case 'placed':
    case 'qualified':
      return CATALOG_RESULT.QUALIFIED;
    case 'not-qualified':
      return CATALOG_RESULT.NOT_QUALIFIED;
    case 'excluded':
    case 'unscored':
      return '';
  }
}

export interface CatalogClassCounts {
  /** XML `numEntries`: every dog the XML lists, less the withdrawn. */
  entries: number;
  /** XML `numStarters`: entries less the absent. */
  competing: number;
  /** XML `numQualifying`. */
  qualifying: number;
  /** XML `numWithdrawals`. */
  withdrawn: number;
}

/**
 * The four numbers AKC Ch.3 §36 requires at the head of each class, computed by
 * the same function that writes `numEntries`, `numStarters`, `numQualifying` and
 * `numWithdrawals` into the AKC XML (owner decision 2026-12-02, "match the XML").
 */
export function countCatalogClass(entries: readonly ReportEntry[]): CatalogClassCounts {
  const tallies = tallyReportEntries(listedReportEntries(entries));
  return {
    entries: tallies.numEntries,
    competing: tallies.numStarters,
    qualifying: tallies.numQualifying,
    withdrawn: tallies.numWithdrawals,
  };
}

/** Rows the catalog lists: every dog the AKC XML lists. */
export function catalogRows(entries: readonly ReportEntry[]): ReportEntry[] {
  return listedReportEntries(entries);
}

/**
 * Placement 1-4 as printed; anything else (including sentinel codes) prints blank.
 * An absent dog prints none: a pulled or scratched dog that was placed before keeps
 * its stored placement, and printing it beside ABS contradicts the Result column.
 */
export function catalogPlacement(entry: ReportEntry): string {
  if (resolveCatalogResult(entry) === CATALOG_RESULT.ABSENT) return '';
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
  // The saved dog row wins (the entry's copy goes stale after a dog edit), null included: that is a
  // cleared alert. `undefined` means no dog row, only what report hydration built around the id.
  const alert = e.dog?.alert_behavior !== undefined ? e.dog.alert_behavior : e.dog_alert_behavior;
  return {
    ...(alert ? { alertBehavior: alert } : {}),
    ...(registeredName ? { registeredName } : {}),
    ...(e.dog?.date_of_birth ? { dateOfBirth: e.dog.date_of_birth } : {}),
    ...(e.dog?.sex ? { sex: e.dog.sex } : {}),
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
