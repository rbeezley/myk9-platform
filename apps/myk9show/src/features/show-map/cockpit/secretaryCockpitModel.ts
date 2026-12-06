import { formatTrialLabel, parseStoredClockTime } from '@myk9/core';
import type { RegistryId } from '@/features/registries';
import { buildAttentionCountByClass } from './secretaryCockpitAttention';
import { nextTrialPaperworkNote } from './trialReprintNote';
import {
  filterFactsOf,
  hasActiveCockpitFilters,
  matchesCockpitClassFilters,
} from './cockpitClassFilters';
import {
  buildCockpitClassLabelResolver,
  compareCockpitClasses,
} from './secretaryCockpitClassLabel';
import type {
  CockpitAttentionKind,
  CockpitLifecycle,
  EvidenceKind,
  EvidenceValue,
  FocusedClassModel,
  ScheduledClassModel,
  SecretaryCockpitAttention,
  SecretaryCockpitClass,
  SecretaryCockpitModel,
  SecretaryCockpitPaperwork,
  SecretaryCockpitSnapshot,
  SecretaryCockpitState,
  SecretaryCockpitTrial,
  TrialScheduleGroupModel,
} from './secretaryCockpitTypes';
import {
  dateKeyInTimeZone,
  formatClock,
  formatTrialDate,
  minuteOfDayInTimeZone,
  operationalMinutes,
} from './cockpitClock';
import { buildScheduleCardStatus } from './scheduleCardStatus';
import { orderTrials } from './trialStanding';
import { SHOW_MAP_WRAP_UP_STATUS } from '../showMapTypes';

const ATTENTION_LIMIT = 3;
const PREPARATION_WINDOW_MINUTES = 30;
const PRE_CLASS_PAPERWORK = new Set(['check-in-sheet', 'scoresheet', 'armband-labels']);

const ATTENTION_PRIORITY: Record<CockpitAttentionKind, number> = {
  blocker: 0,
  'active-work': 1,
  preparation: 2,
  closeout: 3,
  administrative: 4,
};

/** Cockpit trial label: the trial's stored name (MYK9-704), never a prefixed number. */
export function formatTrialIdentity(trial: Pick<SecretaryCockpitTrial, 'name' | 'number'>): string {
  return formatTrialLabel({ name: trial.name, trialNumber: trial.number });
}

function sortedTrials(snapshot: SecretaryCockpitSnapshot): SecretaryCockpitTrial[] {
  // MYK9-2824: the ONE trial order (trialStanding.ts), so Show Desk, the packet panel and the
  // night-before checklist can't disagree.
  return orderTrials(snapshot.trials, trial => ({
    id: trial.id,
    date: trial.date,
    number: trial.storedNumber,
    plannedStartTime: trial.plannedStartTime,
    displayOrder: trial.displayOrder,
    name: trial.name,
  }));
}

/**
 * The day the cockpit opens on (owner, MYK9-953 decision 2): today on a show
 * day; the first show day before the show; the last show day after it. Between
 * two show days, the next one.
 */
function selectDay(snapshot: SecretaryCockpitSnapshot): string | null {
  const dates = [...new Set(snapshot.trials.map(trial => trial.date))].sort();
  if (dates.length === 0) return null;
  const today = dateKeyInTimeZone(snapshot.now, snapshot.timeZone);
  if (dates.includes(today)) return today;
  return dates.find(date => date > today) ?? dates[dates.length - 1]!;
}

function evidence<T>(value: T | null | undefined, kind: EvidenceKind): EvidenceValue<T> {
  return value == null ? { evidence: 'unknown', value: null } : { evidence: kind, value };
}

function lifecycleFor(cls: SecretaryCockpitClass): EvidenceValue<CockpitLifecycle> {
  return evidence(cls.lifecycle, 'recorded');
}

function progressFor(
  cls: SecretaryCockpitClass
): EvidenceValue<{ completed: number; total: number }> {
  if (cls.entryCount == null || cls.scoredCount == null)
    return { evidence: 'unknown', value: null };
  return {
    evidence: 'computed',
    value: { completed: cls.scoredCount, total: cls.entryCount },
  };
}

function toScheduledClass(
  cls: SecretaryCockpitClass,
  label: string,
  timeZone: string,
  derivedAttentionCount = cls.attention.length,
  checklistInUse = true
): ScheduledClassModel {
  const scheduledStart = cls.scheduledStart ?? null;
  return {
    id: cls.id,
    trialId: cls.trialId,
    name: label,
    timeLabel:
      formatClock(cls.revisedExpectedStart, timeZone) ??
      formatClock(scheduledStart, timeZone) ??
      'Time not set',
    scheduledStart,
    expectedStart: cls.revisedExpectedStart ?? scheduledStart,
    // Once a class is under way its real start beats the plan (owner, 2026-10-03).
    startedLabel:
      cls.lifecycle && cls.lifecycle !== 'not-started'
        ? (formatClock(cls.actualStart ?? null, timeZone) ?? null)
        : null,
    finishedLabel:
      cls.lifecycle && cls.lifecycle !== 'not-started'
        ? (formatClock(cls.actualFinish ?? null, timeZone) ?? null)
        : null,
    lifecycle: lifecycleFor(cls),
    progress: progressFor(cls),
    judgeName: cls.judgeName ?? null,
    filterFacts: filterFactsOf(cls),
    attentionCount: derivedAttentionCount,
    closeout: cls.closeout ?? 'none',
    cardStatus: buildScheduleCardStatus(cls, checklistInUse),
  };
}

function sortClasses(
  classes: readonly SecretaryCockpitClass[],
  registryId: RegistryId
): SecretaryCockpitClass[] {
  return [...classes].sort((a, b) =>
    compareCockpitClasses(a, b, cls => parseStoredClockTime(cls.scheduledStart), registryId)
  );
}

function classesForTrials(
  snapshot: SecretaryCockpitSnapshot,
  trials: readonly SecretaryCockpitTrial[]
): SecretaryCockpitClass[] {
  return trials.flatMap(trial =>
    sortClasses(
      snapshot.classes.filter(cls => cls.trialId === trial.id),
      snapshot.registryId
    )
  );
}

function nowMarkerIndex(
  classes: readonly SecretaryCockpitClass[],
  trialDate: string,
  snapshot: SecretaryCockpitSnapshot
): number | null {
  // Quiet mode (MYK9-953 decision 3): only on the day that is actually today.
  if (trialDate !== dateKeyInTimeZone(snapshot.now, snapshot.timeZone)) return null;
  const nowMinutes = minuteOfDayInTimeZone(snapshot.now, snapshot.timeZone);
  const timed = classes.map(cls => parseStoredClockTime(cls.scheduledStart));
  if (timed.every(value => value == null)) return null;
  const firstFutureIndex = timed.findIndex(value => value != null && value > nowMinutes);
  return firstFutureIndex < 0 ? classes.length : firstFutureIndex;
}

function validAttention(item: SecretaryCockpitAttention): boolean {
  if (!item.destination) return true;
  return item.destination.kind === 'command' || item.destination.href.startsWith('/');
}

function preparationAttention(
  cls: SecretaryCockpitClass,
  trial: SecretaryCockpitTrial,
  nowMinutes: number,
  allowUntimed: boolean,
  timeZone: string,
  printTrackingInUse: boolean
): SecretaryCockpitAttention[] {
  // A show that never printed from the app is not nagged to prepare sheets (MYK9-1620).
  if (!printTrackingInUse) return [];
  if (cls.lifecycle !== 'not-started') return [];
  const expectedMinutes = operationalMinutes(
    cls.revisedExpectedStart ?? cls.scheduledStart,
    timeZone
  );
  const minutesUntil = expectedMinutes == null ? null : expectedMinutes - nowMinutes;
  const isImminent =
    minutesUntil != null && minutesUntil >= 0 && minutesUntil <= PREPARATION_WINDOW_MINUTES;
  if (!isImminent && !(expectedMinutes == null && allowUntimed)) return [];

  return cls.paperwork
    .filter(item => PRE_CLASS_PAPERWORK.has(item.reportId))
    .filter(item => item.state === 'unconfirmed' || item.state === 'unknown')
    .filter((item): item is SecretaryCockpitPaperwork & { printHref: string } =>
      Boolean(item.printHref?.startsWith('/'))
    )
    .map(item => ({
      id: `prepare:${cls.id}:${item.reportId}`,
      dedupeKey: `prepare:${cls.id}:${item.reportId}`,
      classId: cls.id,
      kind: 'preparation' as const,
      label: `Prepare ${item.label}`,
      // `unknown` means the print records could not be READ, so "not confirmed
      // printed" would be a claim about the world we cannot support. The chip
      // still belongs -- the secretary should look -- but it has to say which
      // situation it is in.
      reason: (() => {
        const status =
          item.state === 'unknown' ? 'print history unavailable' : 'not confirmed printed';
        return isImminent
          ? `${item.label} ${status} · starts in ${minutesUntil} minutes`
          : `${item.label} ${status} · next in schedule order for ${formatTrialIdentity(trial)}`;
      })(),
      destination: { kind: 'href' as const, href: item.printHref },
    }));
}

/**
 * The show-level "N classes need judge's initials" item counts the same classes that each carry a
 * "Collect judge's initials" item, so the strip would count one problem twice (MYK9-1727). It is
 * dropped only when every class it counts (on any day) has its own item among THESE candidates,
 * so a day filter that hides some of those classes keeps the show-level item.
 */
function withoutCoveredSignatureItem(
  candidates: readonly SecretaryCockpitAttention[],
  allClasses: readonly SecretaryCockpitClass[]
): readonly SecretaryCockpitAttention[] {
  const listed = new Set(
    candidates
      .filter(item => item.id.startsWith('collect-judge-signature:'))
      .map(item => item.classId)
  );
  const covered = allClasses
    .filter(cls => cls.wrapUpStatus === SHOW_MAP_WRAP_UP_STATUS.NEEDS_JUDGE_SIGNATURE)
    .every(cls => listed.has(cls.id));
  return covered ? candidates.filter(item => item.id !== 'classes-needing-signature') : candidates;
}

function buildAttention(
  snapshot: SecretaryCockpitSnapshot,
  scopeTrials: readonly SecretaryCockpitTrial[]
): SecretaryCockpitAttention[] {
  const trialById = new Map(scopeTrials.map(trial => [trial.id, trial]));
  const dayClasses = classesForTrials(snapshot, scopeTrials);
  // Quiet mode (MYK9-953 decision 3): "starts in N minutes" reminders only
  // for classes running today. A class at 8:50 tomorrow is not 20 minutes away
  // at 8:30 tonight.
  const today = dateKeyInTimeZone(snapshot.now, snapshot.timeZone);
  const todaysClasses = dayClasses.filter(cls => trialById.get(cls.trialId)?.date === today);
  const nextNotStarted = todaysClasses.find(cls => cls.lifecycle === 'not-started');
  const nowMinutes = minuteOfDayInTimeZone(snapshot.now, snapshot.timeZone);
  const generated = todaysClasses.flatMap(cls => {
    const trial = trialById.get(cls.trialId);
    return trial
      ? preparationAttention(
          cls,
          trial,
          nowMinutes,
          cls.id === nextNotStarted?.id,
          snapshot.timeZone,
          snapshot.printTrackingInUse
        )
      : [];
  });
  const candidates = [
    ...dayClasses.flatMap(cls =>
      cls.attention.map(item => ({ ...item, classId: item.classId ?? cls.id }))
    ),
    ...generated,
    ...(snapshot.administrativeAttention ?? []),
  ].filter(validAttention);

  const deduped = new Map<string, SecretaryCockpitAttention>();
  for (const item of withoutCoveredSignatureItem(candidates, snapshot.classes)) {
    const key = item.dedupeKey ?? item.id;
    if (!deduped.has(key)) deduped.set(key, item);
  }
  return [...deduped.values()].sort((a, b) => {
    const priority = ATTENTION_PRIORITY[a.kind] - ATTENTION_PRIORITY[b.kind];
    if (priority !== 0) return priority;
    return a.id.localeCompare(b.id);
  });
}

function focusClass(
  classes: readonly SecretaryCockpitClass[],
  focusedClassId: string | undefined
): SecretaryCockpitClass | null {
  const explicit = focusedClassId ? classes.find(cls => cls.id === focusedClassId) : undefined;
  if (explicit) return explicit;
  return (
    classes.find(cls => cls.lifecycle === 'in-progress') ??
    classes.find(cls => cls.lifecycle === 'not-started') ??
    classes[0] ??
    null
  );
}

function paperworkEvidence(state: SecretaryCockpitPaperwork['state']): EvidenceKind {
  if (state === 'current' || state === 'stale') return 'staff-confirmed';
  return state === 'unknown' ? 'unknown' : 'computed';
}

function toFocusedClass(
  cls: SecretaryCockpitClass,
  label: string,
  timeZone: string,
  derivedAttentionCount: number,
  usage: Pick<SecretaryCockpitSnapshot, 'printTrackingInUse' | 'checklistInUse'>
): FocusedClassModel {
  const scheduled = toScheduledClass(
    cls,
    label,
    timeZone,
    derivedAttentionCount,
    usage.checklistInUse
  );
  return {
    ...scheduled,
    printTrackingInUse: usage.printTrackingInUse,
    actualStart: evidence(cls.actualStart, 'recorded'),
    actualFinish: evidence(cls.actualFinish, 'recorded'),
    paperwork: cls.paperwork.map(item => ({ ...item, evidence: paperworkEvidence(item.state) })),
    entryRows: cls.entryRows,
    entries: cls.entries ?? [],
    entriesHidden: cls.entriesHidden ?? 0,
    entriesHeld: cls.entriesHeld ?? 0,
    entriesFiltered: cls.entriesFiltered ?? 0,
  };
}

function buildTrialGroups(
  snapshot: SecretaryCockpitSnapshot,
  openDay: string | null,
  focusedClassId: string | undefined,
  anchorId: string | undefined,
  filters: SecretaryCockpitState,
  scopeTrials: readonly SecretaryCockpitTrial[],
  attentionCountByClass: ReadonlyMap<string, number>,
  labelOf: (cls: SecretaryCockpitClass) => string
): TrialScheduleGroupModel[] {
  const attentionOf = (cls: SecretaryCockpitClass) => attentionCountByClass.get(cls.id) ?? 0;
  return scopeTrials
    .map(trial => {
      const allClasses = sortClasses(
        snapshot.classes.filter(cls => cls.trialId === trial.id),
        snapshot.registryId
      );
      const visibleClasses = allClasses.filter(cls =>
        matchesCockpitClassFilters(filterFactsOf(cls), filters, attentionOf(cls))
      );
      return {
        trialId: trial.id,
        number: trial.number,
        date: trial.date,
        label: `${formatTrialIdentity(trial)} · ${formatTrialDate(trial.date)}`,
        classes: visibleClasses.map(cls =>
          toScheduledClass(
            cls,
            labelOf(cls),
            snapshot.timeZone,
            attentionOf(cls),
            snapshot.checklistInUse
          )
        ),
        nowMarkerIndex: nowMarkerIndex(visibleClasses, trial.date, snapshot),
        // All days opens the default day's trials (owner, 2026-10-02); a
        // single chosen day opens every trial on it.
        defaultOpen:
          openDay === null ||
          trial.date === openDay ||
          trial.id === anchorId ||
          allClasses.some(cls => cls.id === focusedClassId || cls.id === anchorId) ||
          // A Finish class set (MYK9-2693) opens every trial that holds one of its classes.
          ((filters.classIds?.length ?? 0) > 0 && visibleClasses.length > 0),
        nextTrialNote: nextTrialPaperworkNote({
          showId: snapshot.showId,
          trial,
          trials: snapshot.trials,
          classes: snapshot.classes,
        }),
        summary: {
          classCount: allClasses.length,
          inProgressCount: allClasses.filter(cls => cls.lifecycle === 'in-progress').length,
          attentionCount: allClasses.reduce((sum, cls) => sum + attentionOf(cls), 0),
        },
      };
    })
    .filter(group => group.classes.length > 0 || !hasActiveCockpitFilters(filters));
}

export function buildSecretaryCockpitModel(
  snapshot: SecretaryCockpitSnapshot,
  state: SecretaryCockpitState
): SecretaryCockpitModel {
  const trials = sortedTrials(snapshot);
  const available = [...new Set(trials.map(trial => trial.date))].sort();
  // Ticks that name no day of this show are ignored; none left (or every day ticked) is All days.
  const days = (state.selectedDays ?? []).filter(day => available.includes(day)).sort();
  const allDays = days.length === 0 || days.length === available.length;
  const defaultDay = selectDay(snapshot);
  // The day whose trials start open: the one ticked day, else the default day when it is in
  // scope, else the earliest ticked day.
  const selectedDay =
    days.length === 1
      ? days[0]!
      : days.length === 0 || (defaultDay !== null && days.includes(defaultDay))
        ? defaultDay
        : days[0]!;
  const daySet = new Set(days);
  const scopeTrials = allDays ? trials : trials.filter(trial => daySet.has(trial.date));
  const multiDayScope = new Set(scopeTrials.map(trial => trial.date)).size > 1;
  const dayClasses = classesForTrials(snapshot, scopeTrials);
  const explicitFocus = state.focusedClassId
    ? dayClasses.find(cls => cls.id === state.focusedClassId)
    : undefined;
  // A class the URL names but the schedule cannot show (stale id, another day) selects nothing and
  // is reported, never swapped for the default: the wrong running class gets changed that way
  // (MYK9-1996). No class named at all keeps the default below.
  const namedSource = state.focusedClassId
    ? snapshot.classes.find(cls => cls.id === state.focusedClassId)
    : undefined;
  const focusUnavailable =
    state.focusedClassId && !explicitFocus && snapshot.classes.length > 0
      ? {
          id: state.focusedClassId,
          name: namedSource ? buildCockpitClassLabelResolver(snapshot.classes)(namedSource) : null,
        }
      : null;
  // Across several days, the default focus comes from the open day, not from a
  // stale in-progress class on another day.
  const focused = focusUnavailable
    ? null
    : (explicitFocus ??
      (multiDayScope
        ? focusClass(
            classesForTrials(
              snapshot,
              trials.filter(trial => trial.date === selectedDay)
            ),
            undefined
          )
        : null) ??
      focusClass(dayClasses, undefined));
  const allAttention = buildAttention(snapshot, scopeTrials);
  const attentionCountByClass = buildAttentionCountByClass(allAttention);
  const labelOf = buildCockpitClassLabelResolver(snapshot.classes);

  return {
    day: {
      selected: selectedDay,
      days,
      allDays,
      available,
      isToday: days.length === 1 && days[0] === dateKeyInTimeZone(snapshot.now, snapshot.timeZone),
    },
    attention: {
      items: allAttention.slice(0, ATTENTION_LIMIT),
      all: allAttention,
      overflowCount: Math.max(0, allAttention.length - ATTENTION_LIMIT),
    },
    // Every Class scheduled today, unfiltered; `trialGroups` is a filtered slice of these rows and
    // the Filter menu's counts run them through the same predicate (MYK9-812, MYK9-1785).
    daySchedule: dayClasses.map(cls =>
      toScheduledClass(
        cls,
        labelOf(cls),
        snapshot.timeZone,
        attentionCountByClass.get(cls.id) ?? 0,
        snapshot.checklistInUse
      )
    ),
    trialGroups: buildTrialGroups(
      snapshot,
      multiDayScope ? selectedDay : null,
      focused?.id,
      state.anchor,
      state,
      scopeTrials,
      attentionCountByClass,
      labelOf
    ),
    focusUnavailable,
    focusedClass: focused
      ? toFocusedClass(
          focused,
          labelOf(focused),
          snapshot.timeZone,
          allAttention.filter(item => item.classId === focused.id).length,
          snapshot
        )
      : null,
  };
}
