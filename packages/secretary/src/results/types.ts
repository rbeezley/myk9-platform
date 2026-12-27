// packages/secretary/src/results/types.ts

/**
 * Types for electronic result submission to sanctioning organizations.
 */

export interface SubmissionEntry {
  /** Call name / dog name */
  dogName: string;
  breed: string;
  /** Sanctioning registration number (AKC, UKC, etc.) */
  registrationNumber: string | null;
  handlerName: string;
  /** Class identifier, e.g. "Container - Advanced" */
  className: string;
  element: string;
  level: string;
  section: string | null;
  /** Raw result text as recorded by judge: 'Q', 'NQ', 'EXC', etc. */
  resultCode: string | null;
  /** Search time in seconds */
  searchTimeSeconds: number | null;
  /** Total fault count */
  totalFaults: number | null;
  /** Final placement within class (1 = first, null = not placed) */
  finalPlacement: number | null;
  /**
   * Armband number assigned to this entry, or `null` when none is assigned.
   * Never 0: AKC would record 0 as a real catalog number, so the submission
   * page blocks sending until every entry that ran has one
   * (`countMissingArmbandAKCEntries`); the formatter omits `catalogNumber` for
   * a withdrawn entry that has none.
   */
  armbandNumber: number | null;
  /** Trial this entry belongs to — used by formatters to group entries per event */
  trialId: string;
  /** Class this entry belongs to — used by formatters to group entries per class */
  classId: string;
}

export interface SubmissionShow {
  id: string;
  name: string;
  /** Club name that hosts the show */
  clubName: string | null;
  /** Show start date (ISO date string) */
  date: string | null;
  /** AKC/UKC club number or similar */
  clubLicenseNumber: string | null;
  /** Trial secretary full name — drives the <sender name> attribute */
  secretaryName: string | null;
  /** Trial secretary email — drives the <sender responseEmail> attribute */
  secretaryEmail: string | null;
}

export interface SubmissionTrial {
  id: string;
  /** The secretary's label for the trial (`trials.name`), for messages; not part of any file. */
  name?: string;
  trialNumber: string | number;
  date: string | null;
  judgeName: string;
  /** E.g. 'AKC', 'UKC', 'NACSW' */
  organization: string;
  /** E.g. 'scent_work', 'fast_cat' */
  sportType: string;
  /** Sanctioning organization event number (e.g. trials.event_number for AKC) */
  eventNumber: string | null;
}

export interface SubmissionData {
  show: SubmissionShow;
  /** All trials included in this submission (one <event> per trial for AKC) */
  trials: SubmissionTrial[];
  entries: SubmissionEntry[];
}

export interface ResultFormatter {
  /** Sanctioning organization, e.g. 'AKC' */
  organization: string;
  /** Sport type slug, e.g. 'scent_work' */
  sportType: string;
  /**
   * Destination email for electronic submission.
   * null means this formatter does not support direct email sending.
   */
  submissionEmail?: string | null;
  /** Produce the XML string for electronic submission */
  formatXml(data: SubmissionData): string;
}

// ---------------------------------------------------------------------------
// AKC-specific types
// ---------------------------------------------------------------------------

export interface AKCOwnerAddress {
  street: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  country: string | null;
}

/**
 * Every value `entries.result_status` can hold, as enforced by the applied
 * CHECK constraint `entries_result_status_check`.
 *
 * MYK9-323 AC2 — this union is the structural guard, not just documentation.
 * The bug that motivated it was `entry.resultStatus === 'Q'`, a comparison
 * against a value the column cannot store; against this type TypeScript
 * rejects that outright (TS2367, no overlap) instead of leaving it to a test
 * fixture to notice. Widen it only alongside the CHECK constraint.
 */
export type AKCResultStatus =
  'pending' | 'qualified' | 'nq' | 'absent' | 'excused' | 'disqualified' | 'withdrawn';

/** Extends SubmissionEntry with fields required by the AKC electres.xsd schema */
export interface AKCSubmissionEntry extends SubmissionEntry {
  /** Registered name from dog_registrations (AKC org) — for dogName XML attribute */
  dogRegisteredName: string | null;
  /** D = dog (male), B = bitch (female) — from dogs.sex */
  dogGender: 'D' | 'B' | null;
  /** Owner full name (people.first_name + last_name) */
  ownerName: string | null;
  /** Owner mailing address */
  ownerAddress: AKCOwnerAddress | null;
  /** Class time limit in seconds — for courseTime on <class> element */
  timeLimitSeconds: number | null;
  /** entries.entry_status — 'accepted', 'withdrawn', etc. */
  entryStatus: string | null;
  /** entries.check_in_status — 'present', 'absent', etc. */
  checkInStatus: string | null;
  /**
   * entries.result_status. NULL means the column was never set; callers treat
   * that the same as 'pending' — no result recorded. Values arriving from the
   * database must go through `parseAKCResultStatus` at the query boundary.
   */
  resultStatus: AKCResultStatus | null;
  /**
   * entries.left_before_acceptance (MYK9-3567): withdrawn or scratched before anyone accepted it.
   * Absent reads as false: the dog held an accepted entry.
   */
  leftBeforeAcceptance?: boolean;
}

export interface AKCSubmissionData {
  show: SubmissionShow;
  trials: SubmissionTrial[];
  entries: AKCSubmissionEntry[];
}
