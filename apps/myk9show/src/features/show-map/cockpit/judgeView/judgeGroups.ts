/**
 * The Show Desk schedule grouped by judge, then day (MYK9-3662). Pure: the header figures read the
 * whole day scope, the rows only what the filter leaves visible.
 */
import { formatWeekdayLong } from '@/lib/format/dates';
import { judgeNameOrUnsetLabel } from '@/utils/classJudgeDisplay';

import { UNASSIGNED_JUDGE } from '../cockpitClassFilters';
import { operationalMinutes } from '../cockpitClock';
import { groupByKey } from '../printedSheetDescriptor';
import { formatTrialIdentity } from '../secretaryCockpitModel';
import type {
  ScheduledClassModel,
  SecretaryCockpitClass,
  SecretaryCockpitTrial,
} from '../secretaryCockpitTypes';

export interface JudgeRow {
  item: ScheduledClassModel;
  trialLabel: string;
  date: string;
  /** Another of this judge's classes, of a different element or level, has the same start. */
  sameStart: boolean;
}

export interface JudgeGroupDay {
  date: string;
  /** The rows the filter leaves visible. */
  rows: JudgeRow[];
  /** Every class this judge has that day, filtered or not. */
  classIds: string[];
}

export interface JudgeTrial {
  id: string;
  label: string;
  date: string;
  classIds: string[];
}

export interface JudgeGroup {
  key: string;
  /** The assigned judge's person id; null for Unassigned and for a name with no id. */
  judgeId: string | null;
  name: string;
  unassigned: boolean;
  classCount: number;
  /** Null when the entries are not read. */
  entryCount: number | null;
  trials: JudgeTrial[];
  days: JudgeGroupDay[];
  /** One line each, e.g. "2 classes start at 8:00 AM". */
  sameStartNotes: string[];
}

/** Flags same-time classes; A and B sections of one element and level are not a clash. */
function flagSameStart(
  rows: JudgeRow[],
  sourceById: ReadonlyMap<string, SecretaryCockpitClass>,
  dayName: string | null
): string[] {
  const byTime = groupByKey(
    rows.filter(row => row.item.expectedStart && row.item.lifecycle.value === 'not-started'),
    row => row.item.timeLabel
  );
  const notes: string[] = [];
  for (const [time, sameTime] of byTime) {
    const kinds = new Set(
      sameTime.map(row => {
        const source = sourceById.get(row.item.id);
        return source?.element
          ? `${row.item.trialId}|${source.element}|${source.level ?? ''}`
          : row.item.id;
      })
    );
    if (kinds.size < 2) continue;
    sameTime.forEach(row => {
      row.sameStart = true;
    });
    notes.push(`${sameTime.length} classes start at ${time}${dayName ? ` ${dayName}` : ''}`);
  }
  return notes;
}

export function buildJudgeGroups({
  scheduled,
  classes,
  trials,
  visibleIds,
  timeZone,
}: {
  /** Every class of the day scope (`model.daySchedule`). */
  scheduled: readonly ScheduledClassModel[];
  classes: readonly SecretaryCockpitClass[];
  trials: readonly SecretaryCockpitTrial[];
  visibleIds: ReadonlySet<string>;
  timeZone: string;
}): JudgeGroup[] {
  const sourceById = new Map(classes.map(cls => [cls.id, cls]));
  const trialById = new Map(trials.map(trial => [trial.id, trial]));
  const trialOrder = new Map(trials.map((trial, index) => [trial.id, trial.order ?? index]));
  const manyDays = new Set(trials.map(trial => trial.date)).size > 1;

  const members = groupByKey(scheduled, item => item.filterFacts.judge.value);

  const startOf = (item: ScheduledClassModel) =>
    operationalMinutes(item.expectedStart, timeZone) ?? Number.MAX_SAFE_INTEGER;

  const groups = [...members].map(([key, items]): JudgeGroup => {
    const unassigned = key === UNASSIGNED_JUDGE;
    const days = new Map<string, JudgeRow[]>();
    const judgeTrials = new Map<string, JudgeTrial>();
    let entryCount: number | null = 0;
    for (const item of items) {
      const trial = trialById.get(item.trialId);
      if (!trial) continue;
      const label = formatTrialIdentity(trial);
      const seats = sourceById.get(item.id)?.seatCount ?? null;
      entryCount = entryCount === null || seats === null ? null : entryCount + seats;
      const judgeTrial = judgeTrials.get(trial.id) ?? {
        id: trial.id,
        label,
        date: trial.date,
        classIds: [],
      };
      judgeTrial.classIds.push(item.id);
      judgeTrials.set(trial.id, judgeTrial);
      days.set(trial.date, [
        ...(days.get(trial.date) ?? []),
        { item, trialLabel: label, date: trial.date, sameStart: false },
      ]);
    }
    const sameStartNotes: string[] = [];
    const groupDays = [...days]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, rows]) => {
        rows.sort(
          (a, b) =>
            startOf(a.item) - startOf(b.item) ||
            (trialOrder.get(a.item.trialId) ?? 0) - (trialOrder.get(b.item.trialId) ?? 0)
        );
        if (!unassigned) {
          sameStartNotes.push(
            ...flagSameStart(rows, sourceById, manyDays ? formatWeekdayLong(date) : null)
          );
        }
        return {
          date,
          rows: rows.filter(row => visibleIds.has(row.item.id)),
          classIds: rows.map(row => row.item.id),
        };
      });
    const first = items[0]!;
    return {
      key,
      judgeId: unassigned ? null : (sourceById.get(first.id)?.judgeId ?? null),
      name: unassigned ? 'Unassigned' : judgeNameOrUnsetLabel(first.judgeName),
      unassigned,
      classCount: groupDays.reduce((sum, day) => sum + day.classIds.length, 0),
      entryCount,
      trials: [...judgeTrials.values()].sort(
        (a, b) =>
          a.date.localeCompare(b.date) || (trialOrder.get(a.id) ?? 0) - (trialOrder.get(b.id) ?? 0)
      ),
      days: groupDays,
      sameStartNotes,
    };
  });

  return groups
    .filter(group => group.days.some(day => day.rows.length > 0))
    .sort((a, b) => Number(b.unassigned) - Number(a.unassigned) || a.name.localeCompare(b.name));
}
