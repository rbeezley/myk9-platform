/** What the UKC judge's books and the trial score sheet share (MYK9-3829). */
import { isListedOnReport, reportEntryOutcome } from '@/lib/reports/akcReportAccounting';
import { sortByRunOrder } from '@/lib/reports/reportUtils';
import type { ReportEntry, ReportProps } from '@/lib/reports/types';
import { isUnsetJudgeName } from '@/utils/classJudgeDisplay';

import type { Mark } from './drawnForm';

/** A tick box's left and top edges on the page. */
export type Box = readonly [x: number, top: number];

export type UKCElement = 'container' | 'interior' | 'exterior' | 'vehicle' | 'hd';
export type UKCLevel = 'novice' | 'advanced' | 'superior' | 'excellent' | 'master' | 'elite';

const ELEMENT_ORDER: readonly UKCElement[] = ['container', 'interior', 'exterior', 'vehicle', 'hd'];
const LEVEL_ORDER: readonly UKCLevel[] = [
  'novice',
  'advanced',
  'superior',
  'excellent',
  'master',
  'elite',
];

export function ukcElement(entry: ReportEntry): UKCElement | null {
  const element = (entry.classElement ?? '').trim().toLowerCase();
  if (element === 'hd' || element.startsWith('handler')) return 'hd';
  return ELEMENT_ORDER.find(key => key !== 'hd' && element.startsWith(key)) ?? null;
}

export function ukcLevel(entry: ReportEntry): UKCLevel | null {
  const level = (entry.classLevel ?? '').trim().toLowerCase();
  return LEVEL_ORDER.find(key => key === level) ?? null;
}

export function ukcSection(entry: ReportEntry): 'A' | 'B' | null {
  const section = (entry.classSection ?? '').trim().toUpperCase();
  return section === 'A' || section === 'B' ? section : null;
}

/** A tick in one of the form's 7.8 pt boxes, given the box's left and top edges. */
export function tick([x, top]: Box): Mark {
  return { text: 'X', span: [x, x + 7.8], baseline: top + 7 };
}

export function armbandText(entry: ReportEntry): string {
  return entry.armband == null ? '' : String(entry.armband);
}

/** The registered name; a dog with none goes by its call name, so no row is nameless. */
export function dogName(entry: ReportEntry): string {
  return entry.registeredName?.trim() || entry.callName;
}

/** Dogs in the class, held and unaccepted ones left out. */
export function isOnUKCForm(entry: ReportEntry): boolean {
  return isListedOnReport(entry) && reportEntryOutcome(entry) !== 'withdrawn';
}

/** One list per class division, in form order, dogs in run order. */
export function ukcClassLists(entries: ReportEntry[]): ReportEntry[][] {
  const byClass = new Map<string, ReportEntry[]>();
  for (const entry of entries) {
    const key = entry.classId ?? '';
    byClass.set(key, [...(byClass.get(key) ?? []), entry]);
  }
  const rank = (list: ReportEntry[]): [number, number, number] => {
    const first = list[0]!;
    const element = ukcElement(first);
    const level = ukcLevel(first);
    return [
      element ? ELEMENT_ORDER.indexOf(element) : ELEMENT_ORDER.length,
      level ? LEVEL_ORDER.indexOf(level) : LEVEL_ORDER.length,
      ukcSection(first) === 'B' ? 1 : 0,
    ];
  };
  return [...byClass.values()]
    .sort((a, b) => {
      const [left, right] = [rank(a), rank(b)];
      return left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
    })
    .map(list => sortByRunOrder(list));
}

/** 1 for the day's only trial; blank when two trials' order cannot be told (MYK9-827). */
export function ukcTrialOfDay(props: ReportProps): number | undefined {
  return props.trial?.dayTrialNumber ?? (props.trial?.soleTrialOfDay ? 1 : undefined);
}

/** The class's judge and UKC judge number; blank rather than guessed. */
export function classJudge(
  props: ReportProps,
  classId: string | undefined
): { name: string; number: string } {
  const assigned = classId ? props.allClasses?.find(c => c.id === classId)?.judgeName : undefined;
  const name = assigned && !isUnsetJudgeName(assigned) ? assigned.trim() : '';
  return { name, number: props.ukcJudgeNumbers?.[name] ?? '' };
}
