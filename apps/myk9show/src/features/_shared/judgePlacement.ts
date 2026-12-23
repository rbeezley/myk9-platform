/**
 * MYK9-3430: where an exhibitor-facing class list names the judge.
 *
 * A judge usually takes a whole element, so a name is said once: for the whole trial when one
 * judge has it all, else once per element, and on each class only where an element's classes
 * differ. Pure, so the class step and the show page schedule (MYK9-3463) cannot disagree.
 */
import { judgeLine, UNSET_JUDGE_LABEL } from '@/utils/classJudgeDisplay';

export interface ClassJudge {
  /** Tells two judges who share a name apart: the person id where there is one. */
  key: string;
  name: string;
}

/** A judge, `null` for "none assigned yet", `undefined` for "could not be read". */
export type ClassJudgeState = ClassJudge | null | undefined;

export interface JudgeElement {
  element: string;
  classIds: readonly string[];
}

export interface PlacedJudge {
  /** The sentence a screen reader hears on the class's checkbox. */
  text: string;
  /** True when this class's own row shows it, because no heading does. */
  onRow: boolean;
}

export interface JudgePlacement {
  /** "Judge Pat Donovan, all classes", under the trial. */
  trialLine: string | null;
  /** Keyed by element: "Judge Lee Ortiz, all Exterior classes". */
  elementLines: ReadonlyMap<string, string>;
  /** Keyed by class id. Absent when the judge could not be read. */
  classes: ReadonlyMap<string, PlacedJudge>;
  /** What a closed trial lists under its day; null when `trialLine` or nothing says it. */
  summary: string | null;
}

const keyOf = (judge: ClassJudge | null) => judge?.key ?? '';

/** The one judge (or "none") every class shares, or undefined when they differ or are unread. */
function shared(states: ClassJudgeState[]): ClassJudge | null | undefined {
  const [first, ...rest] = states;
  if (first === undefined) return undefined;
  return rest.every(s => s !== undefined && keyOf(s) === keyOf(first)) ? first : undefined;
}

export function placeJudges(
  elements: readonly JudgeElement[],
  judgeOf: (classId: string) => ClassJudgeState
): JudgePlacement {
  const elementLines = new Map<string, string>();
  const classes = new Map<string, PlacedJudge>();
  const states = elements.flatMap(e => e.classIds.map(judgeOf));
  const whole = shared(states);

  if (whole !== undefined) {
    const trialLine = whole ? `${judgeLine(whole.name)}, all classes` : UNSET_JUDGE_LABEL;
    for (const { classIds } of elements) {
      for (const id of classIds) classes.set(id, { text: trialLine, onRow: false });
    }
    return { trialLine, elementLines, classes, summary: null };
  }

  for (const { element, classIds } of elements) {
    const one = classIds.length > 1 ? shared(classIds.map(judgeOf)) : undefined;
    if (one !== undefined) {
      const line = `${judgeLine(one?.name)}, all ${element} classes`;
      elementLines.set(element, line);
      for (const id of classIds) classes.set(id, { text: line, onRow: false });
      continue;
    }
    for (const id of classIds) {
      const judge = judgeOf(id);
      if (judge === undefined) continue;
      classes.set(id, { text: judgeLine(judge?.name), onRow: true });
    }
  }

  const named = new Map(states.flatMap(s => (s ? [[s.key, s.name] as const] : [])));
  const names = [...named.values()].join(', ');
  // A list of names alone would read as "these judge everything", so an unread class drops it.
  const summary =
    !names || states.includes(undefined)
      ? null
      : states.includes(null)
        ? `${names}, some to be announced`
        : names;
  return { trialLine: null, elementLines, classes, summary };
}

export interface CopiedClass {
  sourceClassId: string;
  classId: string;
  /** "Container Novice A in Trial 2 · Sunday, February 7". */
  where: string;
}

/** MYK9-3430: what to say when a copied class lands under someone other than the one picked. */
export function changedJudgeNotes(
  copied: readonly CopiedClass[],
  judgeOf: (classId: string) => ClassJudgeState
): string[] {
  return copied.flatMap(({ sourceClassId, classId, where }) => {
    const from = judgeOf(sourceClassId);
    const to = judgeOf(classId);
    if (from === undefined || to === undefined || keyOf(from) === keyOf(to)) return [];
    if (!to) return [`${where} does not have a judge announced yet.`];
    // Nobody was named on the class picked, so there is no judge to differ from.
    return [`${where} ${from ? 'has a different judge:' : 'is judged by'} ${to.name}.`];
  });
}
