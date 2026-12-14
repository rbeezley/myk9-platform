/**
 * The setup Limits step's rules (MYK9-3043). Two limits, both already editable after a show
 * exists, are written at setup instead:
 * - a class's entry limit, one per class IN EACH TRIAL (a class is element + level + section),
 *   kept in the wizard class's `customizations.maxEntries` and saved as `classes.max_entries`,
 *   the field Edit class edits;
 * - a judge's daily entry limit, one per judge and day, saved with `set_judge_day_capacity`
 *   after the show saves (`judge_assignments.day_capacity_override`).
 * Blank means no limit. Each entry counts once: a dog in three classes is three entries.
 */
import { getWizardClassIdentityKey, type WizardClassItem } from './ClassSelectionStep.helpers';

/** The most an entry limit may be; the database column is an integer. */
export const MAX_ENTRY_LIMIT = 100000;

/**
 * What a judge with no daily limit gets: `get_judge_day_capacity_live` falls back to the show's
 * default and then to 125. A new show has no default of its own, so 125 is what applies.
 */
export const DEFAULT_JUDGE_DAY_CAPACITY = 125;

export type LimitInput =
  { kind: 'blank' } | { kind: 'set'; value: number } | { kind: 'error'; message: string };

/** Reads what the secretary typed in a limit box. */
/** `blankMeans` finishes "or leave empty ..." in the refusal (a judge's blank is the default). */
export function parseLimitInput(text: string, blankMeans = 'for no limit'): LimitInput {
  const WHOLE_NUMBER = `Enter a whole number of 1 or more, or leave empty ${blankMeans}.`;
  const raw = text.trim();
  if (raw === '') return { kind: 'blank' };
  if (!/^\d+$/.test(raw)) return { kind: 'error', message: WHOLE_NUMBER };
  const value = Number(raw);
  if (value < 1) return { kind: 'error', message: WHOLE_NUMBER };
  if (value > MAX_ENTRY_LIMIT) {
    return { kind: 'error', message: `That is more than ${MAX_ENTRY_LIMIT}. Check the number.` };
  }
  return { kind: 'set', value };
}

/** A class's own limit, or undefined when it has none (blank, 0 or unreadable). */
export function ownClassLimit(
  customizations: Record<string, unknown> | undefined
): number | undefined {
  const value = Number(customizations?.maxEntries);
  return Number.isInteger(value) && value >= 1 ? value : undefined;
}

export interface LimitTrial {
  id: string;
  trialDate?: string | undefined;
  classes: WizardClassItem[];
}

const text = (value: unknown) => String(value ?? '');

/** Display name of a class: "Container Novice A", "Detective". */
export function limitClassLabel(cls: WizardClassItem): string {
  return [
    text(cls.customizations.element),
    text(cls.customizations.level),
    text(cls.customizations.section),
  ]
    .filter(part => part !== '')
    .join(' ');
}

/** The grid's columns: levels in rank order with Novice sections split (A, B). */
const LEVEL_ORDER = ['Novice', 'Advanced', 'Excellent', 'Master'];

export function limitColumnLabel(cls: WizardClassItem): string {
  const level = text(cls.customizations.level);
  const section = text(cls.customizations.section);
  return level === '' ? 'Class' : section === '' ? level : `${level} ${section}`;
}

function columnRank(label: string): number {
  const index = LEVEL_ORDER.findIndex(level => label === level || label.startsWith(`${level} `));
  return index === -1 ? LEVEL_ORDER.length : index;
}

export interface LimitGrid {
  /** Column labels, e.g. Novice A, Novice B, Advanced, Excellent, Master. */
  columns: string[];
  /** One row per element, with the trial's class (and its index) in each column it offers. */
  rows: Array<{
    element: string;
    cells: Array<{ column: string; index: number; limit: number | undefined } | null>;
  }>;
}

/** The grid for one trial: element rows by level/section columns. */
export function buildLimitGrid(trial: LimitTrial): LimitGrid {
  const columns = [...new Set(trial.classes.map(limitColumnLabel))].sort(
    (a, b) => columnRank(a) - columnRank(b) || a.localeCompare(b)
  );
  const elements = [...new Set(trial.classes.map(cls => text(cls.customizations.element)))];
  const rows = elements.map(element => ({
    element,
    cells: columns.map(column => {
      const index = trial.classes.findIndex(
        cls => text(cls.customizations.element) === element && limitColumnLabel(cls) === column
      );
      const cls = trial.classes[index];
      return cls ? { column, index, limit: ownClassLimit(cls.customizations) } : null;
    }),
  }));
  return { columns, rows };
}

function withLimit(cls: WizardClassItem, limit: number | undefined): WizardClassItem {
  if (ownClassLimit(cls.customizations) === limit) return cls;
  const customizations = { ...cls.customizations };
  if (limit === undefined) delete customizations.maxEntries;
  else customizations.maxEntries = limit;
  return { ...cls, customizations };
}

/** Class lists after `limitFor` picks each class's limit; only changed trials are returned. */
export function applyLimits(
  trials: readonly LimitTrial[],
  limitFor: (
    trialId: string,
    cls: WizardClassItem,
    current: number | undefined
  ) => number | undefined
): Array<{ id: string; classes: WizardClassItem[] }> {
  const changed: Array<{ id: string; classes: WizardClassItem[] }> = [];
  for (const trial of trials) {
    const classes = trial.classes.map(cls =>
      withLimit(cls, limitFor(trial.id, cls, ownClassLimit(cls.customizations)))
    );
    if (classes.some((cls, index) => cls !== trial.classes[index])) {
      changed.push({ id: trial.id, classes });
    }
  }
  return changed;
}

export interface LimitCounts {
  set: number;
  total: number;
}

export function countTrialLimits(trial: LimitTrial): LimitCounts {
  return {
    set: trial.classes.filter(cls => ownClassLimit(cls.customizations) !== undefined).length,
    total: trial.classes.length,
  };
}

export function countAllLimits(trials: readonly LimitTrial[]): LimitCounts {
  return trials.reduce(
    (sum, trial) => {
      const counts = countTrialLimits(trial);
      return { set: sum.set + counts.set, total: sum.total + counts.total };
    },
    { set: 0, total: 0 }
  );
}

/** How many classes "Fill empty limits" would set. */
export function countEmptyLimits(trials: readonly LimitTrial[]): number {
  const { set, total } = countAllLimits(trials);
  return total - set;
}

/** "Fill empty limits": a limit for every class that has none; existing limits stay. */
export function fillEmptyLimits(trials: readonly LimitTrial[], value: number) {
  return applyLimits(trials, (_trialId, _cls, current) => current ?? value);
}

/**
 * "Copy these limits to the other trials": each other trial's classes take the source trial's
 * limit for the same class (element, level, section); a class the source does not offer is left
 * alone. Returns the changed trials and how many class limits changed.
 */
export function copyTrialLimits(trials: readonly LimitTrial[], sourceId: string) {
  const source = trials.find(trial => trial.id === sourceId);
  const wanted = new Map<string, number | undefined>();
  for (const cls of source?.classes ?? []) {
    wanted.set(getWizardClassIdentityKey(cls), ownClassLimit(cls.customizations));
  }
  const others = trials.filter(trial => trial.id !== sourceId);
  const changed = applyLimits(others, (_id, cls, current) => {
    const key = getWizardClassIdentityKey(cls);
    return wanted.has(key) ? wanted.get(key) : current;
  });
  let count = 0;
  for (const { id, classes } of changed) {
    const before = trials.find(trial => trial.id === id)?.classes ?? [];
    count += classes.filter((cls, index) => cls !== before[index]).length;
  }
  return { changed, count };
}

export interface JudgeDayRow {
  judgeId: string;
  date: string;
}

/** The judge and day pairs the draft schedules: a class with a judge in a dated trial. */
export function collectJudgeDays(trials: readonly LimitTrial[]): JudgeDayRow[] {
  const seen = new Map<string, JudgeDayRow>();
  for (const trial of trials) {
    if (!trial.trialDate) continue;
    for (const cls of trial.classes) {
      if (!cls.judgeId) continue;
      seen.set(judgeDayKey(cls.judgeId, trial.trialDate), {
        judgeId: cls.judgeId,
        date: trial.trialDate,
      });
    }
  }
  return [...seen.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export const judgeDayKey = (judgeId: string, date: string) => `${judgeId}|${date}`;

/** Judge-day limits that still match a scheduled judge and day (a moved trial drops its own). */
export function liveJudgeDayLimits(
  limits: Readonly<Record<string, number>>,
  trials: readonly LimitTrial[]
): Record<string, number> {
  const live = new Set(collectJudgeDays(trials).map(row => judgeDayKey(row.judgeId, row.date)));
  return Object.fromEntries(
    Object.entries(limits).filter(([key, value]) => live.has(key) && value >= 1)
  );
}

/**
 * A class limit above its judge's daily limit on that trial's day: the judge's limit fills
 * first. A warning only, never a blocker.
 */
export function classLimitAboveJudgeLimit(
  limit: number | undefined,
  judgeLimit: number | undefined
): boolean {
  return limit !== undefined && judgeLimit !== undefined && limit > judgeLimit;
}
