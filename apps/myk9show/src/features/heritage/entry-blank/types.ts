// ─── Heritage Entry Blank — prop types ───────────────────────────────────────
//
// `buildEntryBlankProps` is the single assembly point. The PDF document and its
// sections are pure renderers — no hooks, no DB queries, just these props.

/** A single trial row in §II. */
export interface EntryBlankTrialRow {
  /** Roman-numeral label (I, II, III…) from trial_number or display_order. */
  numeral: string;
  /** Formatted date string, e.g. "Fri 12 Jun". */
  dateLabel: string;
  /** Elements offered in this trial (e.g. "Containers · Interiors · Buried"). */
  elementsLabel: string;
  /** Judge's display name, e.g. "C. Beagles". */
  judgeName: string;
  /** "Event number 123", when the trial has one saved (MYK9-3488). */
  eventNumberLabel?: string;
  /** Pre-filled mode: mark this row with ✕. */
  checked: boolean;
}

/** A single class-level row in the §II level grid. */
export interface EntryBlankLevelCell {
  level: string;
  element: string;
  /** Pre-filled mode: mark with ✕. */
  checked: boolean;
}

/** One element column of the class grid, with a letter per level box. */
export interface EntryBlankGridColumn {
  title: string;
  letters: string[];
}

export interface EntryBlankGridBox {
  offered: boolean;
  checked: boolean;
  /** Set when this trial offers two sections of the level; each prints its own box. */
  sections?: { label: string; checked: boolean }[];
}

/** The one trial-by-element-by-level grid (Poster and Magazine, MYK9-3369). */
export interface EntryBlankClassGrid {
  columns: EntryBlankGridColumn[];
  rows: {
    numeral: string;
    eventNumberLabel?: string;
    dateLabel: string;
    judgeName: string;
    /** One array of boxes per column. */
    cells: EntryBlankGridBox[][];
  }[];
  legend: string;
  /** Offered classes the grid has no box for, to be written in. */
  unlisted: { label: string; checked: boolean }[];
}

/** Pre-filled dog particulars (§I). All nullable — blank mode leaves them null. */
export interface EntryBlankDog {
  registeredName: string | null;
  callName: string | null;
  breed: string | null;
  variety: string | null;
  sex: string | null;
  dateOfBirth: string | null;
  placeOfBirth: string | null;
  registrationNumber: string | null;
  /** Sire/dam are not stored in the DB; always null in the current data model. */
  sire: null;
  dam: null;
  breeder: string | null;
  actualOwners: string | null;
  /**
   * True when a dog was supplied but holds no registration with the trial's
   * sanctioning organization, so §I's registered name, breed, variety, and
   * registration number are all blank. Surfaced so the operator learns this
   * before mailing the form to the sanctioning body — a silently blank
   * registration number is a rejected entry. Always false in blank mode
   * (no dog was supplied, so nothing is missing).
   */
  missingRegistration: boolean;
}

/** Pre-filled owner/handler (§III). All nullable. */
export interface EntryBlankOwner {
  ownerName: string | null;
  handlerName: string | null;
  mailingAddress: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  telephone: string | null;
  email: string | null;
  juniorHandlerAge: string | null;
}

/** Fee line items (§IV). */
export interface EntryBlankFees {
  /** What checkout charges, one line per price, e.g. "$30.00 per class" (MYK9-3386). */
  entryFees: string[];
  juniorHandlerFee: string;
  /** Pre-filled total; null in blank mode. */
  totalAmount: string | null;
  /** Pre-filled payment method; null in blank mode. */
  paymentMethod: 'check' | 'money_order' | 'online' | null;
}

/** Mail-to panel (§VI). */
export interface EntryBlankMailTo {
  secretaryName: string | null;
  poBox: string | null;
  cityStateZip: string | null;
  email: string | null;
  emailSubject: string | null;
  /** The ways the club takes a paper entry; absent, the blank prints both (MYK9-3496). */
  methods?: { mail: boolean; email: boolean };
}

/** Full props bundle consumed by HeritageEntryBlankDocument. */
export interface EntryBlankProps {
  // ── Header ──
  clubName: string;
  showTitle: string;
  /** e.g. "An A.K.C. Licensed Trial" */
  licenseLanguage: string;
  /** e.g. "12 – 14 June 2026" */
  dateRange: string;
  /** ISO string for close date; rendered as "3 June 2026 · 8:00 PM Central". */
  entryCloseIso: string | null;
  /** IANA timezone for formatting entry-close time, e.g. "America/Chicago". */
  timezone: string;

  // ── §I ──
  dog: EntryBlankDog;

  // ── §II ──
  trials: EntryBlankTrialRow[];
  levelCells: EntryBlankLevelCell[];
  classGrid: EntryBlankClassGrid;

  // ── Branding (Poster and Magazine) ──
  /** e.g. "AKC"; names the registration number field. */
  registryId: string;
  /** An embedded PNG or JPEG, the only logo a PDF can be sure to draw. */
  logoUrl: string | null;
  accentColor: string | null;

  // ── §III ──
  owner: EntryBlankOwner;

  // ── §IV ──
  fees: EntryBlankFees;

  // ── §V agreement (full text sourced from registry) ──
  agreementText: string;

  // ── §VI ──
  mailTo: EntryBlankMailTo;

  // ── Footer ──
  /** Formatted closing moment, e.g. "3 June 2026, 8:00 PM Central"; the day alone with no time. */
  closeDate: string | null;
  /** Formatted confirmation date, e.g. "6 June". */
  confirmationDate: string | null;
  /** Online entry URL, e.g. "myk9show.com/bckc-spring-2026". */
  onlineEntryUrl: string | null;
}
