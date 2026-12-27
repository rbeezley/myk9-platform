import type { PacketArmband } from './armband.ts';

/**
 * The entry fields the packet actually renders.
 *
 * Declared here rather than imported from `@/lib/reports/types` so this module
 * has NO app-alias imports and can be read by a Deno edge function as-is
 * (MYK9-228 phase 2). The app's `ReportEntry` satisfies this structurally, so
 * every existing caller keeps working without a cast.
 */
/**
 * The `notRunningLabel` of a Pending entry. Pending dogs are listed on the check-in sheet with no
 * order, and (unlike Withdrawn, Pulled or Absent) stay in the entry catalog, as before MYK9-2387.
 */
export const PENDING_NOT_RUNNING_LABEL = 'Pending';

export interface PacketReportEntry {
  id: string;
  /**
   * The armband LABEL as issued, or null when the dog has none yet -- never a
   * numeric sentinel. `entries.armband` and `armbands.armband_number` are both
   * `text` and suffixed armbands ("12A") are real, so a `number` here had no
   * way to hold one; see `armband.ts` (MYK9-243).
   */
  armband: PacketArmband;
  runOrder: number | null;
  /**
   * MYK9-2387: set (to the status the sheet prints, e.g. "Withdrawn") on an entry that is listed
   * on the class's check-in sheet but will not run: it gets no run order and stays off the
   * scoresheet. Absent for a running dog, and for every row the server input builds.
   */
  notRunningLabel?: string | undefined;
  /**
   * MYK9-2387: true on a dog the entry catalog leaves out (withdrawn, pulled or absent by its
   * lifecycle or check-in status). Separate from `notRunningLabel`: a dog only RECORDED absent or
   * withdrawn in its result still prints in the catalog, as it did before.
   */
  omitFromCatalog?: boolean | undefined;
  callName: string;
  breed: string;
  handler: string;
  registrationNumber: string | null;
  section: string | null;
  classId?: string | undefined;
  classElement?: string | undefined;
  classLevel?: string | undefined;
  classSection?: string | undefined;
  trialId?: string | undefined;
  // Present on the app's ReportEntry and harmlessly carried through. Declared
  // so a caller passing a literal is not tripped by excess-property checking,
  // and so it is visible what this module chooses NOT to render.
  dogId?: string | undefined;
  checkInStatus?: string | null | undefined;
  isScored?: boolean | undefined;
  resultText?: string | null | undefined;
  searchTimeSeconds?: number | null | undefined;
  totalFaults?: number | null | undefined;
  finalPlacement?: number | null | undefined;
}

export const EMERGENCY_PACKET_MARKER = 'SNAPSHOT — NOT LIVE' as const;

export interface EmergencyPacketShow {
  id: string;
  name: string;
  clubName?: string;
  organization?: string;
  startDate: string;
  endDate: string;
}

export interface EmergencyPacketTrial {
  id: string;
  date: string;
  name: string;
  trialNumber: string;
  registryId: string;
  /**
   * The trial's IANA time zone, for the judge packet's footer. `emergency_packet_input` does not
   * return it; `generate-trial-packet` reads it from `trials` (packetLookups.ts). A missing one
   * prints on Eastern time, as `getTrialTimezone` does.
   */
  timezone?: string | undefined;
}

export interface EmergencyPacketClass {
  id: string;
  trialId: string;
  name: string;
  element: string;
  level: string;
  section: string | null;
  classNumber: string | null;
  displayOrder: number | null;
  judgeName: string;
  /**
   * Where the class runs, when that is a thing this sport has. Scent work does
   * not use rings; conformation and obedience usually do. Null means "no ring",
   * NOT "unassigned" — nothing in the schema persists a ring today, so a
   * placeholder would be a claim about configuration rather than a fact.
   */
  ringLabel: string | null;
  startTime: string | null;
  timeLimitSeconds: number | null;
  // A scent work class can search several areas, each with its own maximum.
  // A sheet showing only the first is wrong at areas 2 and 3, not merely thin.
  timeLimitArea2Seconds: number | null;
  timeLimitArea3Seconds: number | null;
  /** Authoritative count of areas searched — not "how many limits are filled in". */
  numAreas: number | null;
  /** Hide count for the class header. Null means "not configured", not zero. */
  numHides: number | null;
  /** Distraction count for the class header. Null means "not configured". */
  distractionCount: number | null;
  /**
   * Overrides the trial's registryId for THIS class's scoresheet vocabulary,
   * when a class is sanctioned differently from its trial. Optional because
   * most fixtures and every caller before Task 4 have no reason to set it —
   * `buildEmergencyPacketModel` falls back to the trial's registryId.
   */
  registryId?: string | null;
}

export interface EmergencyPacketInput {
  generatedAt: string;
  show: EmergencyPacketShow;
  trials: EmergencyPacketTrial[];
  classes: EmergencyPacketClass[];
  entries: PacketReportEntry[];
}

export type EmergencyPacketPageKind =
  'cover' | 'catalog' | 'check-in' | 'score-recording' | 'certification' | 'transcription';

export interface EmergencyPacketPageContext {
  showName: string;
  trialDate: string;
  trialLabel?: string;
  ringLabel?: string | undefined;
  classLabel?: string;
  judgeName?: string;
  timeLimitLabel?: string | undefined;
  /**
   * Authoritative area count for the class (see `resolveAreaCount`), carried
   * through so the scoresheet's per-dog time stack never recomputes it from
   * `timeLimitLabel` text. Undefined off the class-level pages (cover,
   * catalog); score-recording always sets it.
   */
  areaCount?: number;
  /** See `EmergencyPacketClass.registryId`. Falls back to the trial's when unset. */
  registryId?: string | null;
  /**
   * Raw hide/distraction counts for the score-recording class header (see
   * `EmergencyPacketClass.numHides`/`distractionCount`). Only score-recording
   * pages render these; `undefined`/`null` prints nothing, never `0`.
   */
  numHides?: number | null;
  distractionCount?: number | null;
}

export interface EmergencyPacketEntry extends PacketReportEntry {
  checkInMark: '';
  resultMark: '';
  runOrderDisplay: string;
}

export interface EmergencyPacketPage {
  kind: EmergencyPacketPageKind;
  title: string;
  pageNumber: number;
  /**
   * Empty string, not the marker, when this page was built with
   * `snapshotMarker: false` (see `EmergencyPacketModel.snapshotMarker`) — a
   * check-in sheet or scoresheet printed from Reports on an ordinary working
   * day is not a degraded-mode snapshot, and stamping it "SNAPSHOT — NOT
   * LIVE" tells a gate steward the paper may be stale when it is not.
   */
  marker: typeof EMERGENCY_PACKET_MARKER | '';
  generatedAt: string;
  context: EmergencyPacketPageContext;
  entries: EmergencyPacketEntry[];
  /** Score-recording only: four to a page, one per quarter. Absent is the full-width sheet. */
  layout?: 'quarter';
}

export interface EmergencyPacketTrialSection extends EmergencyPacketTrial {
  classes: EmergencyPacketClass[];
}

/** One trial day's worth of packet input — see `splitPacketInputByTrialDay`. */
export interface EmergencyPacketDay {
  trialDate: string;
  input: EmergencyPacketInput;
}

export interface EmergencyPacketModel {
  generatedAt: string;
  show: EmergencyPacketShow;
  trials: EmergencyPacketTrialSection[];
  pages: EmergencyPacketPage[];
  /**
   * Whether every page in this model carries the emergency-packet snapshot
   * marker and the PDF is titled as an emergency packet. `true` for the
   * actual emergency trial packet (`EmergencyTrialPacketPanel`, the
   * `generate-trial-packet` cron); `false` for the Reports page's check-in
   * sheet and scoresheet, which reuse this same builder but are printed on
   * an ordinary working day, not during degraded-mode operation.
   */
  snapshotMarker: boolean;
}

export type EmergencyPacketAvailability =
  { available: true } | { available: false; reason: string };

export interface EmergencyPacketDeliveryResult {
  snapshotId: string;
  generatedAt: string;
  recipientCount: number;
  linkExpiresAt: string;
  pageCount: number;
}
