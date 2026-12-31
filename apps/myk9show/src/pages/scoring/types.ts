/**
 * Types for scoring pages
 *
 * Adapts myK9Show's ReplicatedEntry to work with @myk9/scoring-ui hooks.
 */

import { resolveClassSection } from '@/services/entryDisplay/entryDisplaySelectors';
import { classElementLevel } from './classElementLevel';
import type {
  BaseEntry,
  ScoreData,
  ScoresheetEntry,
  ScoresheetClassInfo,
  ScoresheetSportType,
} from '@myk9/scoring-ui';
import type { ScoreSubmissionData } from '@/hooks/useOptimisticScoring';
import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable';
import { replicatedTrialsTable } from '@/services/replication/ReplicatedTrialsTable';
import { replicatedShowsTable } from '@/services/replication/ReplicatedShowsTable';
import type { ReplicatedDog } from '@/services/replication/ReplicatedDogsTable';
import type { ReplicatedClass } from '@/services/replication/ReplicatedClassesTable';
import type { SecretaryEntry } from '@/services/database/entries';
import { applyShowNationals, nationalsScoresheetKey } from './scoresheetNationals';
import { canonicalizeTrialType } from '@/types/template.types';
import { canPrefillSheet, toExistingScore } from './toExistingScore';
import { pullLevel, scoreStamp } from './scoreStamp';
import {
  isRibbonHeld,
  rankClass,
  type PlacementOptions,
} from '@/features/placements/placementRule';

/**
 * Extended entry type for scoring UI
 * Combines entry data with related dog data and result info
 */
export interface ScoringEntry extends BaseEntry {
  /** MYK9-3828: how the dog alerts, for the judge. */
  alertBehavior?: string | undefined;
  // Core identifiers (string IDs from database)
  entryId: string;
  classId: string;
  dogId: string;

  // Display fields
  callName: string;
  handler: string;
  breed: string;
  armband: number;

  // Status and ordering
  status: 'pending' | 'in-ring' | 'scored' | 'pulled' | 'absent';
  inRing: boolean;
  isScored: boolean;
  exhibitorOrder: number;

  // Optional scoring result
  placement?: number;
  result?: ScoringResult;
  /** The recorded coin flip order (1 = won), and Nationals points: both rank the class. */
  tiebreak?: number;
  points?: number;
  /** The stored faults and seconds as ranked: a missing one stays missing, never 0. */
  rankInputs?: { faults: number | null; time: number | null };
  /** Pulled or withdrawn while holding a score: ranked, but not placed (MYK9-3790). */
  ribbonHeld?: boolean;
  /** How pulled the dog was when listed (MYK9-3786); see `pullLevel`. */
  pullLevel?: number;
  /** A ribbon tie still waiting for its coin flip: the placement is not decided. */
  placementUnresolved?: boolean;
  /** Saved score rebuilt for the scoresheet form ("Correct this score"). */
  existingScore?: ScoreData;
  /** The stored score as a paper form opens it: see `scoreStamp`. */
  scoreStamp?: string;

  // For combined A/B class views
  section?: 'A' | 'B';
}

/**
 * Scoring result for an entry
 */
export interface ScoringResult {
  time: number; // milliseconds
  faults: number;
  qualification:
    'Qualified' | 'Not Qualified' | 'Absent' | 'Excused' | 'Disqualified' | 'Withdrawn';
  placement?: number;
  points?: number;
  notes?: string;
  reason?: string;
}

/**
 * Class info for the entry list header
 */
export interface ClassInfo {
  id: string;
  name: string;
  level?: string;
  element?: string;
  /** 'A' or 'B', for the scoresheet's armband badge. */
  section?: string;
  judge?: string;
  maxTime?: string; // "M:SS" format
  entryCount: number;
}

/**
 * Convert ReplicatedEntry + ReplicatedDog to ScoringEntry
 */
/**
 * Resolve the breed shown on a scoresheet.
 *
 * `resolvedBreed` is a THREE-state input, and the distinction is the whole
 * point (MYK9-90 review round 2):
 *
 *  - `undefined` — the caller did no organization-scoped resolution. Fall back
 *    to whatever the entry/dog record carries.
 *  - a string    — the dog's registration with the sanctioning organization.
 *  - `null`      — the caller DID resolve against the organization and the dog
 *    holds no registration with it. That is an answer, not a missing input, so
 *    no fallback may override it. Letting `??`/`||` run on past it is exactly
 *    how a UKC-only dog printed its UKC breed on an AKC scoresheet.
 *
 * There is no `'Unknown Breed'` substitute: a blank is the honest render.
 */
function resolveScoringBreed(
  resolvedBreed: string | null | undefined,
  dog: ReplicatedDog | null,
  entry: ReplicatedEntry
): string {
  if (resolvedBreed !== undefined) return resolvedBreed ?? '';
  return dog?.breed || entry.dogBreed || entry.dog_breed || '';
}

export function toScoringEntry(
  entry: ReplicatedEntry,
  dog: ReplicatedDog | null,
  index: number,
  resolvedBreed?: string | null | undefined
): ScoringEntry {
  const armband = parseInt(entry.armband || '0', 10) || 0;
  const status = mapEntryStatus(entry.status);

  // Check result_status/resultStatus to detect scored entries (set by optimistic scoring)
  // Exclude 'pending' — that's the DB default for unscored entries
  const resultStatus = entry.result_status || entry.resultStatus || '';
  const hasResult = !!resultStatus && resultStatus !== 'pending';
  const isScored = status === 'scored' || hasResult;

  const existingScore = toExistingScore(entry);
  const stamp = scoreStamp(entry);

  const tiebreak = entry.placementTiebreak ?? entry.placement_tiebreak;
  const ribbonHeld = isRibbonHeld(entry.checkInStatus, entry.entryStatus);
  const points = entry.points_earned;
  const pulled = pullLevel(entry.checkInStatus, entry.entryStatus);

  // Build result object from replicated entry fields
  const result: ScoringResult | undefined = hasResult
    ? {
        time: Math.round((entry.search_time_seconds || entry.searchTimeSeconds || 0) * 1000),
        faults: entry.total_faults ?? entry.totalFaults ?? 0,
        qualification: mapResultStatusToQualification(resultStatus),
        ...(entry.disqualification_reason ? { reason: entry.disqualification_reason } : {}),
      }
    : undefined;

  return {
    // BaseEntry required fields — hash UUID to unique integer for DnD
    id: hashStringToInt(entry.id),

    // String IDs for database operations
    entryId: entry.id,
    classId: entry.classId || '',
    dogId: entry.dogId || '',
    alertBehavior: entry.dogAlertBehavior || dog?.alertBehavior || undefined,

    // Display fields
    callName: dog?.callName || dog?.name || entry.dogCallName || entry.dog_call_name || 'Unknown',
    handler: entry.handler || 'Unknown Handler',
    breed: resolveScoringBreed(resolvedBreed, dog, entry),
    armband,

    // Status
    status: isScored ? 'scored' : status,
    inRing: !isScored && status === 'in-ring',
    isScored,
    ...(ribbonHeld && { ribbonHeld }),
    pullLevel: pulled,
    exhibitorOrder: entry.runOrder || armband || index + 1,
    ...(result && { result }),
    ...(tiebreak != null && { tiebreak }),
    ...(points != null && { points }),
    rankInputs: {
      faults: entry.total_faults ?? entry.totalFaults ?? null,
      time: entry.search_time_seconds ?? entry.searchTimeSeconds ?? null,
    },
    ...(existingScore && { existingScore }),
    scoreStamp: stamp,
    // Note: section is optional and not available on ReplicatedEntry
    // It would need to be passed from class data if needed
  };
}

/**
 * Adapt the canonical secretary show row to the established scoring model.
 * This keeps the scoring list on the same show-scoped rows as Show Desk and
 * Class Details while preserving the existing scoring UI contract.
 */
export function secretaryEntryToScoringEntry(entry: SecretaryEntry, index: number): ScoringEntry {
  const scoringStatus =
    entry.is_scored || entry.check_in_status === 'completed'
      ? 'scored'
      : entry.is_in_ring || entry.check_in_status === 'in-ring'
        ? 'in-ring'
        : entry.check_in_status === 'pulled' ||
            entry.entry_status === 'withdrawn' ||
            entry.entry_status === 'scratched'
          ? 'pulled'
          : undefined;
  const replicatedEntry: ReplicatedEntry = {
    id: entry.id,
    classId: entry.class_id ?? undefined,
    showId: entry.show_id ?? undefined,
    trialId: entry.trial_id ?? undefined,
    dogId: entry.dog_id ?? undefined,
    handlerId: entry.handler_id ?? undefined,
    armband: entry.armband ?? undefined,
    handler: entry.handler ?? undefined,
    status: scoringStatus,
    entryStatus: entry.entry_status ?? undefined,
    checkInStatus: entry.check_in_status as ReplicatedEntry['checkInStatus'],
    isInRing: entry.is_in_ring ?? undefined,
    runOrder: entry.run_order ?? undefined,
    isScored: entry.is_scored ?? undefined,
    resultStatus: entry.result_status ?? undefined,
    searchTimeSeconds: entry.search_time_seconds ?? undefined,
    totalFaults: entry.total_faults ?? undefined,
    judgeNotes: entry.judge_notes,
    disqualification_reason: entry.disqualification_reason,
    scoringCompletedAt: entry.scoring_completed_at,
    dogCallName: entry.dog?.call_name ?? entry.dog?.name ?? undefined,
    dogBreed: entry.dog?.breed ?? undefined,
  };

  return toScoringEntry(replicatedEntry, null, index);
}

/**
 * The class's placements by the shared rule (`rankClass`, the offline port of the
 * server's), so the paper sheet ranks, ties and breaks ties as every other screen does
 * (MYK9-3751).
 */
export function calculatePlacements(
  entries: ScoringEntry[],
  /** Null when the ranking rule cannot be read: no dog is placed. */
  options: PlacementOptions | null = { isNationals: false, timed: true }
): ScoringEntry[] {
  const ranked =
    options &&
    rankClass(
      entries.map(e => ({
        id: e.entryId,
        status: e.result?.qualification === 'Qualified' ? 'qualified' : null,
        scored: e.isScored,
        held: e.ribbonHeld === true,
        faults: e.rankInputs ? e.rankInputs.faults : (e.result?.faults ?? null),
        points: e.points ?? null,
        time: e.rankInputs ? e.rankInputs.time : e.result ? e.result.time / 1000 : null,
        tiebreak: e.tiebreak ?? null,
      })),
      options
    );

  return entries.map(entry => {
    const { placement: _placement, placementUnresolved: _unresolved, ...rest } = entry;
    const placed = ranked?.get(entry.entryId);
    if (!placed?.placement) return rest;
    return {
      ...rest,
      placement: placed.placement,
      ...(placed.tie === 'unresolved' && { placementUnresolved: true }),
    };
  });
}

/**
 * Hash a string (UUID) to a stable positive integer for DnD IDs
 */
function hashStringToInt(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 31 + str.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) || 1;
}

/**
 * Map result_status values to qualification display text
 */
function mapResultStatusToQualification(resultStatus: string): ScoringResult['qualification'] {
  switch (resultStatus.toLowerCase()) {
    case 'qualified':
    case 'q':
      return 'Qualified';
    case 'not_qualified':
    case 'not qualified':
    case 'nq':
      return 'Not Qualified';
    case 'absent':
    case 'abs':
      return 'Absent';
    case 'excused':
    case 'ex':
      return 'Excused';
    case 'disqualified':
    case 'dq':
      return 'Disqualified';
    case 'withdrawn':
      return 'Withdrawn';
    default:
      return 'Not Qualified';
  }
}

/**
 * Map database status to scoring status
 */
function mapEntryStatus(dbStatus?: string): ScoringEntry['status'] {
  switch (dbStatus?.toLowerCase()) {
    case 'in-ring':
    case 'inring':
    case 'in_ring':
      return 'in-ring';
    case 'scored':
    case 'completed':
      return 'scored';
    case 'pulled':
    case 'scratched':
      return 'pulled';
    case 'absent':
    case 'no-show':
      return 'absent';
    default:
      return 'pending';
  }
}

/**
 * Convert ReplicatedClass to ClassInfo
 */
export function toClassInfo(
  cls: ReplicatedClass,
  entryCount: number,
  judgeName?: string
): ClassInfo {
  const { element, level } = classElementLevel(cls);
  const section = resolveClassSection(cls.section);

  return {
    id: cls.id,
    name: cls.name,
    ...(level ? { level } : {}),
    ...(element ? { element } : {}),
    ...(section ? { section } : {}),
    ...(judgeName ? { judge: judgeName } : {}),
    maxTime: formatTimeLimitFromClass(cls.timeLimitSeconds),
    entryCount,
  };
}

/**
 * Format timeLimitSeconds from the class record to M:SS display string.
 * A class with no saved time has no limit -- never an invented 3:00 (MYK9-1086).
 */
function formatTimeLimitFromClass(timeLimitSeconds?: number): string {
  if (!timeLimitSeconds || timeLimitSeconds <= 0) return 'Not set';
  const seconds = timeLimitSeconds;
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

// ── Shared scoring page utilities ──────────────────────────────────────────

export type Organization = 'AKC' | 'UKC' | 'ASCA' | 'Unknown';
export type SportType =
  | 'scent-work'
  | 'scent-work-nationals'
  | 'nosework'
  | 'rally'
  | 'obedience'
  | 'agility'
  | 'fast-cat'
  | 'unknown';

/**
 * Map a sport_type code (e.g. 'akc-scent-work') to organization and sport type.
 * The code is derived at runtime via deriveSportType(org, trialType).
 */
export function mapSportType(sportTypeCode: string): {
  organization: Organization;
  sportType: SportType;
} {
  switch (sportTypeCode) {
    case 'akc-scent-work':
      return { organization: 'AKC', sportType: 'scent-work' };
    case 'akc-scent-work-nationals':
      return { organization: 'AKC', sportType: 'scent-work-nationals' };
    case 'akc-fast-cat':
      return { organization: 'AKC', sportType: 'fast-cat' };
    case 'ukc-nosework':
      return { organization: 'UKC', sportType: 'nosework' };
    case 'ukc-rally':
      return { organization: 'UKC', sportType: 'rally' };
    case 'ukc-obedience':
      return { organization: 'UKC', sportType: 'obedience' };
    case 'asca-scent-detection':
      return { organization: 'ASCA', sportType: 'scent-work' };
    default:
      return { organization: 'Unknown', sportType: 'unknown' };
  }
}

/**
 * Derive the sport_type code from an organization and trial discipline.
 * Inverse of mapSportType() — used when creating/editing trials.
 * Returns null for org/discipline combos without a registered scoresheet.
 */
const SPORT_TYPE_BY_ORG_DISCIPLINE: Record<string, string> = {
  'AKC:Scent Work': 'akc-scent-work',
  'AKC:Scent Work Nationals': 'akc-scent-work-nationals',
  'AKC:FastCAT': 'akc-fast-cat',
  'UKC:Nosework': 'ukc-nosework',
  'UKC:Rally': 'ukc-rally',
  'UKC:Obedience': 'ukc-obedience',
  'UKC:Obedience & Rally': 'ukc-obedience',
  'ASCA:Scent Detection': 'asca-scent-detection',
};

const trialToken = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]/g, '');

const SPORT_TYPE_LOOKUP = new Map(
  Object.entries(SPORT_TYPE_BY_ORG_DISCIPLINE).map(([key, code]) => {
    const [org = '', discipline = ''] = key.split(':');
    return [`${org}:${trialToken(discipline)}`, code] as const;
  })
);

export function deriveSportType(
  organization: string,
  trialType: string | null | undefined
): string | null {
  if (!trialType) return null;
  // Stored values come as display labels, snake_case and historic "ORG Label" aliases;
  // canonicalizeTrialType resolves the enum ones, the raw token covers the rest
  // (e.g. "Scent Work Nationals").
  const discipline = canonicalizeTrialType(trialType) ?? trialType;
  return SPORT_TYPE_LOOKUP.get(`${organization.toUpperCase()}:${trialToken(discipline)}`) ?? null;
}

/**
 * Sport code for a show whose registry is known but whose trial type has no
 * scoresheet. `mapSportType` reads it as unknown, so the page shows "Scoresheet
 * Not Available" instead of the class-name fallback guessing AKC.
 */
export const UNRESOLVED_SPORT_TYPE = 'unresolved';

/**
 * Sport code for a UKC/ASCA trial that has no trial type at all. Reads as unknown in
 * `mapSportType` like {@link UNRESOLVED_SPORT_TYPE}, but lets the page say WHY and
 * where to fix it instead of showing a bare "not available".
 */
export const MISSING_TRIAL_TYPE_SPORT_TYPE = 'unresolved-missing-trial-type';

/** Registries whose sheets must never be guessed from a class name. */
const STRICT_REGISTRIES = new Set(['ASCA', 'UKC']);

/** Resolve sport type for a class by walking trial → show → deriveSportType. */
export async function resolveSportTypeForClass(
  trialId: string | undefined
): Promise<string | null> {
  if (!trialId) return null;
  const trial = await replicatedTrialsTable.getTrialById(trialId);
  if (!trial?.showId) return null;
  const show = await replicatedShowsTable.get(trial.showId);
  if (!show?.organization) return null;
  const derived = applyShowNationals(deriveSportType(show.organization, trial.trialType), show);
  if (derived) return derived;
  if (!STRICT_REGISTRIES.has(show.organization.toUpperCase())) return null;
  return trial.trialType?.trim() ? UNRESOLVED_SPORT_TYPE : MISSING_TRIAL_TYPE_SPORT_TYPE;
}

/**
 * The live scoresheet a class scores on: the trial's sport type when it resolves,
 * else the class name -- the same resolution AtShowScoresheetPage makes.
 */
export async function scoresheetKeyForClass(
  trialId: string | undefined,
  className: string
): Promise<ScoresheetSportType | null> {
  const derived = await resolveSportTypeForClass(trialId);
  const { organization, sportType } = derived
    ? mapSportType(derived)
    : detectScoresheetType({ name: className } as ClassInfo);
  return toRegistryKey(organization, sportType);
}

/**
 * Detect organization and sport type from class name.
 * @deprecated Use deriveSportType(org, trialType) + mapSportType() instead.
 * Kept as fallback for edge cases where org/trialType are unavailable.
 */
export function detectScoresheetType(classInfo: ClassInfo): {
  organization: Organization;
  sportType: SportType;
} {
  const name = classInfo.name.toLowerCase();

  let organization: Organization = 'AKC';
  if (name.includes('ukc') || name.includes('united kennel')) {
    organization = 'UKC';
  } else if (name.includes('asca') || name.includes('australian shepherd')) {
    organization = 'ASCA';
  } else if (name.includes('akc') || name.includes('american kennel')) {
    organization = 'AKC';
  }

  let sportType: SportType = 'unknown';
  if (name.includes('nationals') || name.includes('national')) {
    sportType = 'scent-work-nationals';
  } else if (name.includes('fast cat') || name.includes('fastcat')) {
    sportType = 'fast-cat';
  } else if (name.includes('nosework')) {
    sportType = 'nosework';
  } else if (name.includes('scent detection')) {
    sportType = 'scent-work';
  } else if (
    name.includes('container') ||
    name.includes('interior') ||
    name.includes('exterior') ||
    name.includes('buried') ||
    name.includes('scent') ||
    name.includes('handler disc')
  ) {
    sportType = 'scent-work';
  } else if (name.includes('rally')) {
    sportType = 'rally';
  } else if (name.includes('obedience')) {
    sportType = 'obedience';
  } else if (name.includes('agility')) {
    sportType = 'agility';
  }

  return { organization, sportType };
}

/** Map organization + sport string to ScoresheetSportType registry key. */
export function toRegistryKey(org: string, sport: string): ScoresheetSportType | null {
  const key = `${org}:${sport}`;
  switch (key) {
    case 'AKC:scent-work':
      return 'AKC_SCENT_WORK';
    case 'AKC:scent-work-nationals':
      return nationalsScoresheetKey();
    case 'AKC:fast-cat':
      return 'AKC_FASTCAT';
    case 'UKC:nosework':
      return 'UKC_NOSEWORK';
    case 'UKC:rally':
      return 'UKC_RALLY';
    case 'UKC:obedience':
      return 'UKC_OBEDIENCE';
    case 'ASCA:scent-work':
      return 'ASCA_SCENT_DETECTION';
    default:
      return null;
  }
}

/** Convert ScoringEntry to ScoresheetEntry for scoresheet props. */
export function toScoresheetEntry(
  entry: ScoringEntry,
  classInfo: ClassInfo,
  sheetKey?: ScoresheetSportType | null
): ScoresheetEntry {
  return {
    id: entry.entryId,
    armband: entry.armband,
    dogName: entry.callName,
    ...(entry.breed && { breed: entry.breed }),
    handlerName: entry.handler,
    ...(entry.alertBehavior && { alertBehavior: entry.alertBehavior }),
    className: classInfo.name,
    ...(classInfo.element != null && { element: classInfo.element }),
    ...(classInfo.level != null && { level: classInfo.level }),
    ...(classInfo.section && { section: classInfo.section }),
    ...(entry.existingScore && canPrefillSheet(sheetKey) && { existingScore: entry.existingScore }),
    // Timers left on the device from before this save are stale (MYK9-2007).
    ...(entry.isScored && { hasSavedScore: true }),
  };
}

/** Convert ClassInfo to ScoresheetClassInfo for scoresheet props. */
export function toScoresheetClassInfo(
  info: ClassInfo,
  trialDate?: string,
  trialNumber?: string,
  trialName?: string
): ScoresheetClassInfo {
  return {
    element: info.element || '',
    level: info.level || '',
    ...(trialDate && { trialDate }),
    ...(trialNumber && { trialNumber }),
    ...(trialName && { trialName }),
    ...(info.judge && { judgeName: info.judge }),
  };
}

/**
 * Convert ScoreData from a scoresheet into the optimistic scoring payload shape.
 * Strips zero/empty values to keep the payload lean.
 */
export function toOptimisticScorePayload(scoreData: ScoreData): ScoreSubmissionData['scoreData'] {
  return {
    resultText: scoreData.resultText,
    searchTime: scoreData.searchTime || '',
    faultCount: scoreData.faultCount || 0,
    ...(scoreData.areaTimes &&
      scoreData.areaTimes.length > 0 && { areaTimes: scoreData.areaTimes }),
    ...(scoreData.nonQualifyingReason && { nonQualifyingReason: scoreData.nonQualifyingReason }),
    ...(scoreData.element && { element: scoreData.element }),
    ...(scoreData.level && { level: scoreData.level }),
    // Pass the scoresheet's ACTUAL count/point values, including a real 0. These
    // are authoritative for a full score submission, so stripping zeros made a
    // correction from N→0 omit the field — leaving the cached (nonzero) value to
    // re-upload and go stale on the server (secretary reports). See the write
    // mapping in useOptimisticScoring.
    correctCount: scoreData.correctCount,
    incorrectCount: scoreData.incorrectCount,
    finishCallErrors: scoreData.finishCallErrors,
    points: scoreData.points,
    ...(Object.keys(scoreData.areas).length > 0 && { areas: scoreData.areas }),
  };
}
