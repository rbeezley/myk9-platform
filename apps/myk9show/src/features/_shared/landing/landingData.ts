import { formatTrialLabel } from '@myk9/core';
import type { Trial } from '@/components/trials/types/trial.types';
import { getLiveExperienceSnapshot } from '@/features/experience/experienceSnapshot';
import { getTrialRegistry, getTrialTimezone } from '@/features/registries';
import type { ConfirmedJudgeAssignment } from '@/services/database/_shared/judgeNamesByClass';
import type { Show } from '@/types/show-types';
import { formatFee } from '@/utils/format';
import { formatJudgeResidence } from '@/utils/formatJudgeResidence';
import { formatWeekdayMonthDay } from '@/lib/format/dates';
import { canonicalizeWebsiteUrl } from '@/lib/websiteUrl';
import {
  buildCommitteeFacts,
  buildOfficerFacts,
  buildScoutingStatementFact,
  pickSupplementalFacts,
  type PremiumOfficerFact,
  type PremiumRegistryStatementFact,
} from '@/features/premium/premiumFacts';
import { showPublicFacts } from '../../../../../../supabase/functions/_shared/showPublicFacts.ts';
import { offeredDayOfFee } from '@/features/_shared/dayOfFee';
import type { EntryWindow } from '@/features/_shared/entryWindowMoment';
import { showEntryWindow } from './entryWindowContext';
import { everyClassHasJudge, judgedTrialsPhrase, trialJudgeLines } from './publicJudges';
import { hasShowHappened } from './showResults';
import { entryFeeToday, listedEntryFee } from '@/components/shows/overview/quickInfoLabels';
import { buildLandingEntryWindow, type LandingEntryWindow } from './entryWindowLabels';

/**
 * Accommodation websites are secretary-typed free text rendered as public
 * links by several templates: canonicalize once here (undefined when unsafe)
 * so every template's href and label agree.
 */
export function canonicalizeAccommodationUrl<T extends object>(item: T): T & { url?: string } {
  // The typed supplemental shape has no `url`, but stored JSON can carry one.
  const { url } = item as { url?: unknown };
  if (typeof url !== 'string' || !url) return item;
  const canonical = canonicalizeWebsiteUrl(url);
  if (canonical) return { ...item, url: canonical };
  const withoutUrl = { ...item } as Record<string, unknown>;
  delete withoutUrl.url;
  return withoutUrl as T;
}

export interface LandingTrial {
  id: string;
  /** trials.name — the display label (MYK9-704). */
  name?: string;
  trialNumber: number | string;
  date: string | null;
  judgeName?: string;
}

export type LandingJudgesState = 'loading' | 'error' | 'ready';

export interface LandingJudge {
  id: string;
  name: string;
  city?: string | null;
  trials: string[];
  /** Raw trial numbers this judge sits, in trial order (for "TRIALS 01 · 02" chip labels). */
  trialNumbers?: Array<number | string>;
  /** The same trials by id, for rows keyed on the trial. */
  trialIds?: string[];
  elements: string[];
}

export interface LandingJourneyStep {
  date: string | null;
  label: string;
  description: string;
  /** "5:00 PM" on the entry milestones, so a timeline names the moment, not just the day. */
  time?: string;
  status: 'done' | 'active' | 'future';
}

export interface LandingFee {
  label: string;
  amount: string;
}

export interface LandingAccommodation {
  name: string;
  address?: string;
  phone?: string;
  url?: string;
  type?: string;
}

/** One "Event Committee: A, B, C" line, so every style's existing officers list prints it. */
function committeeAsOfficerFacts(names: ReadonlyArray<string> | null | undefined) {
  const members = buildCommitteeFacts(names);
  return members.length > 0 ? [{ title: 'Event Committee', name: members.join(', ') }] : [];
}

export interface LandingData<
  TTrial extends LandingTrial = LandingTrial,
  TJudge extends LandingJudge = LandingJudge,
  TFee extends LandingFee = LandingFee,
  TAccommodation extends LandingAccommodation = LandingAccommodation,
> {
  clubName: string;
  /**
   * MYK9-2635: false when clubName is the "the host club" fallback, so initials, monograms and
   * show codes are not derived from it. Absent on a hand-built fixture (read as known).
   */
  clubKnown?: boolean;
  showName: string;
  showSubtitle: string;
  welcomeText: string | null;
  trialChairName: string | null;
  entryOpenDate: string | null;
  entryCloseDate: string | null;
  /**
   * MYK9-2686: the entry window with its times, in the show's zone: the zone the countdown
   * closes in, the closing time, and the labels every style prints for the opening and closing.
   * Absent only on a hand-built fixture, which then prints and counts by the day alone.
   */
  entryWindow?: LandingEntryWindow;
  confirmationDate: string | null;
  trialStartDate: string | null;
  trialEndDate: string | null;
  timezone: string;
  venueName: string | null;
  venueAddress: string | null;
  venueCity: string | null;
  trials: TTrial[];
  judges: TJudge[];
  /** `ready` only once the judge read settled: loading and failed reads are not "no judges". */
  judgesState?: LandingJudgesState;
  /** False while any class or trial has no judge. Absent on a hand-built fixture (read as true). */
  judgesComplete?: boolean;
  /** Said beside the judge count: the trials needing judges, or what is missing. */
  judgedTrials?: string;
  /** The judge line per trial id. Absent until the judge read has succeeded. */
  trialJudgeLines?: ReadonlyMap<string, string>;
  entryCount: number | null;
  entryLimit: number | null;
  fees: TFee[];
  /** What a new entry pays today, as the browse card prints it; null with no first-entry fee. */
  feeToday?: string | null;
  accommodations: TAccommodation[];
  vetClinic: { name: string; address: string; phone: string } | null;
  coverImageUrl: string | null;
  pullQuote: string | null;
  pullQuoteAttribution: string | null;
  hospitalityNotes: string | null;
  awardsDescription: string | null;
  houseRulesNotes: string | null;
  secretaryName: string | null;
  secretaryEmail: string | null;
  licenseLanguage: string;
  memberClubLanguage: string;
  /**
   * MYK9-2043: the registry's fixed statement about scouting the trial location, the same
   * fact the premium PDF prints. Null (or absent) for a registry that requires none.
   */
  scoutingStatement?: PremiumRegistryStatementFact | null;
  /**
   * MYK9-2044: "AKC recording fee: $5.50 per entry", read from the published snapshot so the
   * public page states what the published premium PDF prints. Null when none was stated.
   */
  recordingFee?: string | null;
  /**
   * MYK9-2045: the club's Officers list as "Title: Name" facts, the same the premium PDF
   * prints, then (MYK9-2064) one "Event Committee: A, B" line. [] when none is listed or the
   * read has not finished.
   */
  clubOfficers?: PremiumOfficerFact[];
  journeySteps: LandingJourneyStep[];
  entryWizardUrl: string;
  /** The show has passed or was cancelled: rosters read as final, not as still filling. */
  rosterIsFinal?: boolean;
  /** True only when the officials read succeeded and no secretary is listed. */
  secretaryKnownNone?: boolean;
}

export function toRoman(value: number | string | null | undefined): string {
  if (value == null) return '';
  let number = typeof value === 'string' ? Number.parseInt(value, 10) : value;
  if (Number.isNaN(number) || number <= 0) return String(value);

  const numerals: Array<[number, string]> = [
    [1000, 'M'],
    [900, 'CM'],
    [500, 'D'],
    [400, 'CD'],
    [100, 'C'],
    [90, 'XC'],
    [50, 'L'],
    [40, 'XL'],
    [10, 'X'],
    [9, 'IX'],
    [5, 'V'],
    [4, 'IV'],
    [1, 'I'],
  ];
  let result = '';
  for (const [amount, numeral] of numerals) {
    while (number >= amount) {
      result += numeral;
      number -= amount;
    }
  }
  return result || String(value);
}

export function buildJourneySteps(
  entryOpenDate: string | null,
  entryCloseDate: string | null,
  confirmationDate: string | null,
  trialStartDate: string | null,
  trialEndDate: string | null,
  /** MYK9-2686: the entry milestones sit at the window's instants, not at midnight UTC. */
  entryWindow?: LandingEntryWindow
): LandingJourneyStep[] {
  const now = Date.now();
  const makeStep = (
    date: string | null,
    label: string,
    description: string,
    moment?: { instant: Date | null; time: string | undefined }
  ): LandingJourneyStep => {
    const time = moment?.time;
    const text = time ? `${description} at ${time}` : description;
    const extra = time ? { time } : {};
    if (!date) return { date, label, description: text, ...extra, status: 'future' };
    const timestamp = (moment?.instant ?? new Date(date)).getTime();
    if (timestamp <= now) return { date, label, description: text, ...extra, status: 'done' };
    if (timestamp - now < 7 * 24 * 60 * 60 * 1000) {
      return { date, label, description: text, ...extra, status: 'active' };
    }
    return { date, label, description: text, ...extra, status: 'future' };
  };

  return [
    makeStep(entryOpenDate, 'Entries open', 'Online entry portal opens', {
      instant: entryWindow?.opensAt ?? null,
      time: entryWindow?.open?.clock,
    }),
    makeStep(entryCloseDate, 'Entries close', 'Final deadline for all entries', {
      instant: entryWindow?.closesAt ?? null,
      time: entryWindow?.close?.clock,
    }),
    makeStep(confirmationDate, 'Confirmations sent', 'Draw complete — armbands assigned'),
    makeStep(trialStartDate, 'Trial begins', 'First runs of the event'),
    makeStep(trialEndDate, 'Trial concludes', 'Final runs, awards ceremony'),
  ].filter(step => step.date !== null);
}

/**
 * One label per trial a judge sits. A label shared by two of those trials is
 * suffixed with the trial's date ("Trial 1 (Sat, Oct 31)") so neither reads as
 * a duplicate; a label unique to one trial is left as-is.
 */
function judgeTrialLabels(assigned: readonly LandingTrial[]): string[] {
  const labels = assigned.map(trial =>
    formatTrialLabel({ name: trial.name, trialNumber: trial.trialNumber })
  );
  // INTENT: same-name, same-day trials render with identical labels by design (Richard, 2026-09-24,
  // MYK9-704): the data has no public discriminator and the case is a secretary data-entry error.
  // Both assignments are still listed, so none is hidden; do not add a synthetic suffix.
  return labels.map((label, index) => {
    const shared = labels.filter(other => other === label).length > 1;
    const day = shared ? formatWeekdayMonthDay(assigned[index]?.date) : '';
    return day ? `${label} (${day})` : label;
  });
}

export function buildLandingData(
  show: Show | null | undefined,
  currentTrial: Trial | null | undefined,
  allTrials: Trial[],
  entryCount: number | null,
  judgeAssignments: readonly ConfirmedJudgeAssignment[] = [],
  judgesState: LandingJudgesState = 'ready',
  /** undefined = not known yet (loading or failed); null = the read succeeded and none is listed. */
  secretary?: { name: string | null; email: string | null } | null,
  clubOfficers?: ReadonlyArray<{ position: string; name: string }> | null,
  /** MYK9-2064: the Event Committee names (the show's own list, else the club's). */
  committee?: ReadonlyArray<string> | null,
  /** The window the page that owns the show resolved once; absent, it is read from the show alone. */
  entryWindowInput?: EntryWindow
): LandingData {
  const liveExperience = show ? getLiveExperienceSnapshot(show) : null;
  // The same normalised template facts the premium PDF prints (features/premium/premiumFacts).
  const supplemental = pickSupplementalFacts(liveExperience?.supplemental);
  const supplementalRecord = liveExperience?.supplemental as Record<string, unknown> | undefined;
  const registry = getTrialRegistry(currentTrial);
  const timezone = getTrialTimezone(currentTrial);
  // MYK9-2635: club, venue, closing date, limit and day-of fee by the same rule as the premium PDF,
  // the emails and the calendar feed.
  const facts = showPublicFacts(
    show
      ? {
          location: show.location,
          venue_name: show.venueName,
          address: show.address,
          city: show.city,
          state: show.state,
          zip_code: show.zipCode,
          entry_close_date: show.entryCloseDate,
          max_total_entries: show.maxTotalEntries,
          day_of_show_fee: offeredDayOfFee(show),
        }
      : null,
    { name: show?.clubName }
  );
  // The show's window, never a trial's close date (MYK9-2686): the server gates on the show's,
  // and a show with no close day has no closing instant to advertise.
  const entryCloseDate = facts.entryCloseDate;
  const entryWindow = buildLandingEntryWindow(entryWindowInput ?? showEntryWindow(show));
  const trialStartDate = show?.startDate ?? null;
  const trialEndDate = show?.endDate ?? null;

  const trials = allTrials
    .slice()
    // MYK9-282: this was parseInt(trialNumber) subtraction. trials.trial_number is
    // TEXT ("Saturday Trial", "UKC-Nosework"), so both sides were NaN, the comparator
    // returned NaN for every pair, and the sort silently did nothing.
    //
    // Date is the PRIMARY key, not the label. Sorting by label alone reorders a
    // multi-day show: Heartland has "Saturday Trial" on Aug 1 and "ASCA-ScentDetection"
    // on Aug 2, and alphabetically ASCA leads — putting day two before day one on a
    // public page. The label is only a tiebreaker within a single date, numeric-aware
    // so "Trial 2" precedes "Trial 10". Undated trials sort last rather than jumping
    // to the front on an empty-string compare.
    .sort((left, right) => {
      const leftDate = left.trialDate ?? '';
      const rightDate = right.trialDate ?? '';
      if (leftDate !== rightDate) {
        if (!leftDate) return 1;
        if (!rightDate) return -1;
        return leftDate.localeCompare(rightDate);
      }
      return String(left.trialNumber ?? '').localeCompare(
        String(right.trialNumber ?? ''),
        undefined,
        {
          numeric: true,
        }
      );
    })
    .map<LandingTrial>(trial => ({
      id: trial.id,
      ...(trial.name ? { name: trial.name } : {}),
      trialNumber: trial.trialNumber ?? '',
      date: trial.trialDate ?? null,
      ...(trial.judge ? { judgeName: trial.judge } : {}),
    }));

  // A judge's assignments are keyed by trial ID: trial names are not unique, so
  // de-duplicating by label hid one of two same-named trials (MYK9-704).
  // MYK9-985: a judge is one person however many trials they sit, so confirmed assignments
  // collapse by person id; the legacy `trial.judge` string (never populated today) collapses
  // by name.
  const judgeMap = new Map<
    string,
    { name: string; city: string | null; assigned: Map<string, LandingTrial> }
  >();
  const addJudge = (
    key: string,
    name: string,
    trial: LandingTrial | undefined,
    city: string | null = null
  ) => {
    const entry = judgeMap.get(key) ?? { name, city, assigned: new Map<string, LandingTrial>() };
    if (!entry.city && city) entry.city = city;
    if (trial) entry.assigned.set(trial.id, trial);
    judgeMap.set(key, entry);
  };
  for (const trial of trials) {
    if (trial.judgeName) addJudge(`name:${trial.judgeName}`, trial.judgeName, trial);
  }
  const trialsById = new Map(trials.map(trial => [trial.id, trial]));
  // Same fallback as the replication mapper (`row.trial_id ?? cls.trial_id`): a class-level
  // assignment has no trial_id of its own, so its owning trial is the one holding the class.
  const trialIdByClassId = new Map<string, string>();
  for (const showTrial of show?.trials ?? []) {
    for (const classInfo of showTrial.classes ?? [])
      trialIdByClassId.set(classInfo.id, showTrial.id);
  }
  const resolvedAssignments = judgeAssignments.map(assignment => ({
    ...assignment,
    trialId:
      assignment.trialId ??
      (assignment.classId ? (trialIdByClassId.get(assignment.classId) ?? null) : null),
  }));
  const assignmentsInTrialOrder = [...resolvedAssignments].sort(
    (left, right) =>
      trials.findIndex(trial => trial.id === left.trialId) -
      trials.findIndex(trial => trial.id === right.trialId)
  );
  for (const assignment of assignmentsInTrialOrder) {
    const name = `${assignment.firstName ?? ''} ${assignment.lastName ?? ''}`.trim();
    if (!name) continue;
    addJudge(
      `person:${assignment.personId}`,
      name,
      assignment.trialId ? trialsById.get(assignment.trialId) : undefined,
      formatJudgeResidence(assignment.city, assignment.state)
    );
  }
  const judges = Array.from(judgeMap.values()).map<LandingJudge>(
    ({ name, city, assigned }, index) => ({
      id: `judge-${index}`,
      name,
      city,
      trials: judgeTrialLabels([...assigned.values()]),
      trialNumbers: [...assigned.values()].map(trial => trial.trialNumber),
      trialIds: [...assigned.keys()],
      elements: [],
    })
  );

  // A trial with every class cancelled needs no judge (MYK9-3493).
  const cancelledTrialIds = new Set(
    (show?.trials ?? []).filter(t => t.allClassesCancelled).map(t => t.id)
  );
  const openTrials = trials.filter(trial => !cancelledTrialIds.has(trial.id));
  const trialClasses = openTrials.map(trial => ({
    id: trial.id,
    classIds: [...trialIdByClassId].flatMap(([classId, id]) => (id === trial.id ? [classId] : [])),
  }));

  const judgesComplete = everyClassHasJudge(trialClasses, resolvedAssignments);

  // The show's own total limit, the same value the premium PDF prints (a trial's own limit has
  // no screen that sets it, MYK9-2229).
  const entryLimit = facts.entryLimit;

  const fees: LandingFee[] = [];
  // The first-entry fee as set, a deliberate 0 included; the shared rule covers the day-of fee.
  // MYK9-3179: once the early-entry discount has ended, a new entry pays the higher price, so the
  // landing says so, as the browse card and the wizard do (same rule, `entryFeeToday`, same zone).
  // The show's entry-window zone, the one browse, the wizard and checkout price in.
  const discountOver = show
    ? entryFeeToday(show, entryWindow.timeZone)?.tier === 'early_discount_over'
    : false;
  if (show?.preEntryFee) {
    fees.push({
      label: discountOver ? 'Early entry (ended)' : 'Entry fee',
      amount: formatFee(show.preEntryFee),
    });
  }
  if (facts.dayOfFee !== null) {
    fees.push({
      label: discountOver ? 'Regular entry' : 'Day-of entry',
      amount: formatFee(facts.dayOfFee),
    });
  }

  const todayFee = show ? listedEntryFee(show, entryWindowInput ?? showEntryWindow(show)) : null;
  const feeToday = todayFee === null ? null : formatFee(todayFee);

  return {
    clubName: facts.clubName,
    clubKnown: facts.clubKnown,
    showName: show?.name ?? '',
    showSubtitle: `${registry.licenseLanguage} · ${allTrials.length} Trial${allTrials.length === 1 ? '' : 's'}`,
    welcomeText: null,
    trialChairName: null,
    entryOpenDate: show?.entryOpenDate ?? null,
    entryCloseDate,
    entryWindow,
    confirmationDate: currentTrial?.confirmationDate ?? null,
    trialStartDate,
    trialEndDate,
    timezone,
    venueName: null,
    // One line ("Venue to be announced" when none), the line the premium cover prints.
    venueAddress: facts.venueOneLine,
    venueCity: null,
    trials,
    judges,
    judgesState,
    judgesComplete,
    judgedTrials: judgedTrialsPhrase(judgesComplete, openTrials.length),
    ...(judgesState === 'ready'
      ? { trialJudgeLines: trialJudgeLines(trialClasses, resolvedAssignments) }
      : {}),
    entryCount,
    entryLimit,
    fees,
    feeToday,
    accommodations: supplemental.accommodations.map(canonicalizeAccommodationUrl),
    vetClinic: supplemental.vetClinic,
    coverImageUrl: supplemental.coverImageUrl,
    pullQuote:
      typeof supplementalRecord?.pullQuote === 'string' ? supplementalRecord.pullQuote : null,
    pullQuoteAttribution:
      typeof supplementalRecord?.pullQuoteAttribution === 'string'
        ? supplementalRecord.pullQuoteAttribution
        : null,
    hospitalityNotes: supplemental.hospitalityNotes,
    awardsDescription: supplemental.awardsDescription,
    houseRulesNotes: supplemental.additionalNotes,
    secretaryName: secretary?.name ?? null,
    secretaryEmail: secretary?.email ?? null,
    licenseLanguage: registry.licenseLanguage,
    memberClubLanguage: registry.memberClubLanguage,
    scoutingStatement: buildScoutingStatementFact(registry.id),
    recordingFee:
      typeof liveExperience?.recordingFee === 'string' ? liveExperience.recordingFee : null,
    clubOfficers: [...buildOfficerFacts(clubOfficers), ...committeeAsOfficerFacts(committee)],
    // MYK9-3349: a cancelled show has no entry journey ahead of it to list.
    journeySteps:
      show?.status === 'cancelled'
        ? []
        : buildJourneySteps(
            show?.entryOpenDate ?? null,
            entryCloseDate,
            currentTrial?.confirmationDate ?? null,
            trialStartDate,
            trialEndDate,
            entryWindow
          ),
    entryWizardUrl: show?.id ? `/shows/${show.id}/register` : '/shows',
    rosterIsFinal: hasShowHappened(show) || show?.status === 'cancelled',
    secretaryKnownNone: secretary === null,
  };
}
