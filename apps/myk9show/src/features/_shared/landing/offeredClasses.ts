import { formatTrialLabel } from '@myk9/core';
import { resolveDisplayDate } from './calendarDate';
import type { Show, ShowTrial } from '@/types/show-types';
import { getTrialRegistry } from '@/features/registries';
import { levelProgressionRank } from '@/features/premium/pdf/bodies/classOrder';
import { buildClassDisambiguator, type ClassIdentity } from '../classLabel';
import type { PublicClassState } from './publicFullness';
import { placeJudges, type ClassJudgeState } from '../judgePlacement';
import { judgeLine } from '@/utils/classJudgeDisplay';

/**
 * The offered-classes view of a show, grouped trial -> element -> level.
 *
 * INTENT: let a signed-out exhibitor decide whether a show is worth entering
 * without an account and without leaving the premium. The question this answers
 * is "does this show offer the thing my dog is entered for" — if a show runs no
 * Interior and Interior is what they want, they should learn that here.
 *
 * Grouping is by TRIAL first because a show runs several, often more than one
 * on the same day, and each offers its own elements. "This show has Interior"
 * is the wrong answer when only Saturday's trial does — the exhibitor needs to
 * know WHICH trial to enter, not merely that the element exists somewhere in
 * the weekend. Trial identity therefore includes the date: two trials on one
 * day are common and their names do not always distinguish them.
 *
 * LEVELS follow the trial's registry's own progression (MYK9-3482: AKC runs
 * Novice, Advanced, Excellent, Master). A level that registry does not know
 * keeps the order it arrived in, after the known ones.
 *
 * ELEMENT ordering is FIRST-SEEN, never alphabetical and never a hardcoded element
 * list. The repo carries several AKC element orders
 * (`Interior, Exterior, Container, Buried`), but they are AKC's, and
 * `trials.registry_id` is per-trial, so a non-AKC trial can use a vocabulary
 * those lists do not cover. First-seen preserves whatever order the classes
 * already carry, which is the secretary's own.
 */

export interface OfferedLevel {
  /**
   * The exhibitor-facing label, not the raw `classes.level` column. Normally
   * identical to it; it carries the extra words when two classes of one element
   * share a level and only their names tell them apart. See `levelLabel`.
   */
  level: string;
  /** Section letters when a level is split (A/B). Empty when it is not split. */
  sections: string[];
  /** MYK9-3368: set when every class behind this label is full in the same way. */
  state?: PublicClassState;
  /** MYK9-3368: set, per section letter, when the sections of a split level differ. */
  sectionStates?: Record<string, PublicClassState>;
}

export interface OfferedElement {
  element: string;
  levels: OfferedLevel[];
  /** MYK9-3431: "Judge Lee Ortiz, all Exterior classes", when one judge has the element. */
  judgeLine?: string;
  /** Set instead of `judgeLine` when the element's classes differ: its levels, judge by judge. */
  judgeGroups?: Array<{ key: string; judgeLine: string; levels: OfferedLevel[] }>;
}

export interface OfferedClassesTrial {
  trialId: string;
  trialName: string;
  date: string | null;
  elements: OfferedElement[];
  /** "Judge Pat Donovan, all classes", or that nobody is assigned yet. */
  judgeLine?: string;
}

/** A class row as it reaches the landing, with only the fields we read. */
export interface ClassLike {
  id?: string | null | undefined;
  element?: string | null | undefined;
  level?: string | null | undefined;
  section?: string | null | undefined;
  name?: string | null | undefined;
}

/**
 * Elements and levels are free text in the database. Trim, and treat blank as
 * absent so a stray space does not open an empty "" group in the UI.
 */
function clean(value: string | null | undefined): string | null {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Fall back to the class name when `element` is unset. A show whose classes
 * predate element tagging still has a name, and showing the name beats showing
 * nothing to an exhibitor trying to decide.
 */
function elementLabel(cls: ClassLike): string | null {
  return clean(cls.element) ?? clean(cls.name);
}

/**
 * The exhibitor-facing label for a class within its element group.
 *
 * Usually this is just the level — "Advanced". But a show can run two classes
 * that share an element AND a level: the seeded Heartland Saturday trial runs
 * both "Interior Advanced" and "Interior Advanced Preliminary". Grouping on the
 * level alone silently merged those into one entry, so the premium told a
 * prospective exhibitor the show offered one Interior Advanced class when it
 * offers two (MYK9-487). It failed quietly — no error, just a shorter list.
 *
 * So anything in the class NAME that the element, level and section do not
 * already account for is kept, and the two read as "Advanced" and "Advanced
 * Preliminary". A name that merely restates element + level + section adds
 * nothing and is discarded, which is what keeps "Interior Novice A" and
 * "Interior Novice B" merged into one level with two sections rather than
 * splitting into two.
 *
 * The rule itself lives in `classLabel.ts` because the registration wizard's
 * class chips need the same answer (MYK9-489) — those two screens are read
 * minutes apart by the same exhibitor, so two rules would drift.
 */
function levelLabel(
  cls: ClassLike,
  element: string,
  level: string,
  disambiguate: (cls: ClassIdentity) => string
): string {
  const extra = disambiguate({ name: cls.name, element, level, section: cls.section });
  if (!extra) return level;
  return level ? `${level} ${extra}` : extra;
}

/** The classes behind one level label, by section letter ('' for an unsplit class). */
type LevelClasses = Array<{
  id: string;
  section: string;
  state: PublicClassState | undefined;
}>;

/**
 * A class with no section is a class of its own beside the sectioned ones at its level: ASCA runs
 * "Novice" and "Novice C" (MYK9-3685). Collected under one label, the letter hid the plain class.
 */
export function splitPlainFromSectioned<T>(
  items: readonly T[],
  sectionOf: (item: T) => string
): T[][] {
  const plain = items.filter(item => !sectionOf(item));
  const sectioned = items.filter(item => sectionOf(item));
  return plain.length && sectioned.length ? [plain, sectioned] : [[...items]];
}

/** One level's labels, the plain class first. */
function toLevels(level: string, classes: LevelClasses): OfferedLevel[] {
  // With no level named there is nothing to print for the plain class, so nothing to split.
  if (!level) return [toLevel(level, classes)];
  return splitPlainFromSectioned(classes, c => c.section).map(part => toLevel(level, part));
}

function toLevel(level: string, classes: LevelClasses): OfferedLevel {
  const sections = [...new Set(classes.map(c => c.section).filter(Boolean))].sort();
  // A label says "full" only when every class it stands for is; a mixed group says nothing.
  const shared = (group: LevelClasses): PublicClassState | undefined =>
    group.every(c => c.state === group[0]?.state) ? group[0]?.state : undefined;

  const state = shared(classes);
  if (state) return { level, sections, state };

  const sectionStates: Record<string, PublicClassState> = {};
  for (const section of sections) {
    const own = shared(classes.filter(c => c.section === section));
    if (own) sectionStates[section] = own;
  }
  return Object.keys(sectionStates).length > 0
    ? { level, sections, sectionStates }
    : { level, sections };
}

/** The fields of a class that decide what it is called in an offered-classes list. */
export interface LabelledClass<T> {
  element: string;
  /** The exhibitor-facing level label (see `levelLabel`); '' when none is stated. */
  level: string;
  /** Section letter, '' for an unsplit class. */
  section: string;
  source: T;
}

/** One trial's classes, each with the words that name it. Classes with no element or name drop. */
export function labelTrialClasses<T extends ClassLike>(classes: readonly T[]): LabelledClass<T>[] {
  // Scoped to this trial: two classes only compete for one label within the
  // trial an exhibitor is reading. A Saturday and a Sunday "Interior Advanced"
  // are already separated by their trial headings.
  const disambiguate = buildClassDisambiguator(
    classes.map(cls => ({
      name: cls.name,
      element: elementLabel(cls) ?? '',
      level: clean(cls.level) ?? '',
      section: cls.section,
    }))
  );

  return classes.flatMap(cls => {
    const element = elementLabel(cls);
    if (!element) return [];
    // A class with an element but no level still belongs under that element.
    // '' is the "no level stated" bucket and renders as the element alone.
    const level = levelLabel(cls, element, clean(cls.level) ?? '', disambiguate);
    return [{ element, level, section: clean(cls.section) ?? '', source: cls }];
  });
}

function groupTrial(
  trial: ShowTrial,
  states: ReadonlyMap<string, PublicClassState>,
  judgeOf: ((classId: string) => ClassJudgeState) | undefined
): OfferedClassesTrial | null {
  const byElement = new Map<string, Map<string, LevelClasses>>();
  const registryId = getTrialRegistry(trial).id;
  const levelRanks = new Map<string, number>();

  for (const { element, level, section, source } of labelTrialClasses(
    (trial.classes ?? []) as ClassLike[]
  )) {
    const levels = byElement.get(element) ?? new Map<string, LevelClasses>();
    byElement.set(element, levels);

    levelRanks.set(level, levelProgressionRank(clean(source.level) ?? '', registryId));

    const grouped = levels.get(level) ?? [];
    levels.set(level, grouped);
    grouped.push({
      id: source.id ?? '',
      section,
      state: source.id ? states.get(source.id) : undefined,
    });
  }

  if (byElement.size === 0) return null;

  const sorted = [...byElement].map(([element, levels]) => ({
    element,
    levels: [...levels].sort(([a], [b]) => (levelRanks.get(a) ?? 0) - (levelRanks.get(b) ?? 0)),
  }));
  // The entry step's rule (MYK9-3430): say a name once, as high up as it is true.
  // A cancelled trial has nobody judging it.
  const judgeRead = trial.status === 'cancelled' ? undefined : judgeOf;
  const judges =
    judgeRead &&
    placeJudges(
      sorted.map(({ element, levels }) => ({
        element,
        classIds: levels.flatMap(([, grouped]) => grouped.map(c => c.id)),
      })),
      judgeRead
    );

  return {
    trialId: trial.id,
    trialName: formatTrialLabel({ name: trial.name, trialNumber: trial.trialNumber }),
    date: clean(trial.date),
    ...(judges?.trialLine ? { judgeLine: judges.trialLine } : {}),
    elements: sorted.map(({ element, levels }) => {
      const offered = {
        element,
        levels: levels.flatMap(([level, grouped]) => toLevels(level, grouped)),
      };
      const line = judges?.elementLines.get(element);
      if (line) return { ...offered, judgeLine: line };
      if (!judgeRead || !judges || judges.trialLine) return offered;
      const judgeGroups = splitByJudge(levels, judgeRead);
      if (!judgeGroups) return offered;
      // One group names the whole element, so its levels stay on the element's own line.
      const [only, ...others] = judgeGroups;
      return others.length === 0
        ? { ...offered, judgeLine: only?.judgeLine ?? '' }
        : { ...offered, judgeGroups };
    }),
  };
}

/** One element's levels under each of its judges; null while the judges are unread. */
function splitByJudge(
  levels: ReadonlyArray<[string, LevelClasses]>,
  judgeOf: (classId: string) => ClassJudgeState
): OfferedElement['judgeGroups'] | null {
  const byJudge = new Map<string, { name: string | null; levels: Map<string, LevelClasses> }>();
  for (const [level, grouped] of levels) {
    for (const cls of grouped) {
      const judge = judgeOf(cls.id);
      if (judge === undefined) return null;
      const group = byJudge.get(judge?.key ?? '') ?? {
        name: judge?.name ?? null,
        levels: new Map<string, LevelClasses>(),
      };
      byJudge.set(judge?.key ?? '', group);
      group.levels.set(level, [...(group.levels.get(level) ?? []), cls]);
    }
  }
  const groups = [...byJudge].map(([key, group]) => ({
    key,
    judgeLine: judgeLine(group.name),
    levels: [...group.levels].flatMap(([level, grouped]) => toLevels(level, grouped)),
  }));
  // A group with nothing to print would read as that judge having the whole element.
  const unnamed = (level: OfferedLevel) => !level.level && !level.sections.length && !level.state;
  return groups.length > 1 && groups.some(group => group.levels.every(unnamed)) ? null : groups;
}

/**
 * Build the grouped offered-classes view. Trials with no classes are dropped
 * rather than rendered empty: a trial whose classes are not published yet is
 * noise to an exhibitor, not information. Returns an empty array when the show
 * has nothing to show, and the caller then renders no section at all.
 */
export function buildOfferedClasses(
  show: Show | null | undefined,
  states: ReadonlyMap<string, PublicClassState> = new Map(),
  judgeOf?: (classId: string) => ClassJudgeState
): OfferedClassesTrial[] {
  const trials = show?.trials ?? [];
  return trials
    .map(trial => groupTrial(trial, states, judgeOf))
    .filter((trial): trial is OfferedClassesTrial => trial !== null);
}

/**
 * Weekday + short date, e.g. "Sun, Oct 25".
 *
 * Routed through `resolveDisplayDate` rather than `new Date(iso)` on purpose:
 * these columns are `timestamptz` holding midnight UTC for what is really a
 * calendar day, so naive formatting renders the previous day everywhere behind
 * UTC. All eight landings shipped that bug once already; the rule lives in
 * `calendarDate.ts` and this reuses it instead of adding a ninth copy.
 */
export function formatTrialDay(iso: string | null | undefined): string | null {
  if (!iso) return null;
  try {
    const { date } = resolveDisplayDate(iso);
    if (Number.isNaN(date.getTime())) return null;
    return date.toLocaleDateString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return null;
  }
}

/** Anchor id for the offered-classes section, shared by the link and section. */
export const OFFERED_CLASSES_ANCHOR = 'offered-classes';
