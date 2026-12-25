import { isUnsetJudgeName } from '@/utils/classJudgeDisplay';
import type { ReportProps } from './types';

type ReportClass = NonNullable<ReportProps['allClasses']>[number];

/** One judge's classes in a trial. `judgeName` is null for classes with no judge yet. */
export interface JudgeClasses {
  judgeName: string | null;
  classes: ReportClass[];
}

function realName(name: string | null | undefined): string | null {
  return isUnsetJudgeName(name) ? null : (name as string).trim();
}

/** A cancelled class was not judged. A trial with nothing else keeps them, so it still prints. */
function judgedClasses(classes: ReadonlyArray<ReportClass>): ReportClass[] {
  const held = classes.filter(cls => (cls.status ?? '').toLowerCase() !== 'cancelled');
  return held.length > 0 ? held : [...classes];
}

/** The trial's classes grouped by judge, in class order. */
export function classesByJudge(classes: ReadonlyArray<ReportClass>): JudgeClasses[] {
  const groups = new Map<string | null, ReportClass[]>();
  for (const cls of judgedClasses(classes)) {
    const name = realName(cls.judgeName);
    groups.set(name, [...(groups.get(name) ?? []), cls]);
  }
  return [...groups].map(([judgeName, group]) => ({ judgeName, classes: group }));
}

/**
 * Every judge of the trial, for the official forms. They never print the trial's "Multiple
 * judges" summary (MYK9-3514); the trial's own judge counts only when no class names one.
 */
export function trialJudgeNames(props: ReportProps): string[] {
  const names = classesByJudge(props.allClasses ?? []).flatMap(group =>
    group.judgeName ? [group.judgeName] : []
  );
  if (names.length > 0) return names;
  const fallback = realName(props.trial?.judgeName);
  return fallback && fallback !== 'Multiple judges' ? [fallback] : [];
}

/**
 * The props of one Judge's Report per judge: the judge's own classes under the judge's name.
 * A trial with no named judge keeps one copy with the name left blank.
 */
export function judgeReportCopies(props: ReportProps): ReportProps[] {
  const { trial } = props;
  if (!trial) return [props];

  const named = classesByJudge(props.allClasses ?? []).filter(group => group.judgeName);
  if (named.length === 0) {
    return [{ ...props, trial: { ...trial, judgeName: trialJudgeNames(props)[0] ?? '' } }];
  }
  return named.map(group => ({
    ...props,
    trial: { ...trial, judgeName: group.judgeName as string },
    allClasses: group.classes,
  }));
}
