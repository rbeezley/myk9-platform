import { formatTrialLabel } from '@myk9/core';

import { getJudgeDayHref } from '@/features/results-tab/resultsTabRoutes';
import { isUnsetJudgeName } from '@/utils/classJudgeDisplay';

import { formatJudgeDayDate } from '../judgeDay';
import { judgeSignOffWording } from '../judgeSignOff';
import { attentionClassNames } from '../showAttention';
import { SHOW_MAP_WRAP_UP_STATUS } from '../showMapTypes';
import { buildCockpitClassLabelResolver } from './secretaryCockpitClassLabel';
import type {
  SecretaryCockpitAttention,
  SecretaryCockpitClass,
  SecretaryCockpitTrial,
} from './secretaryCockpitTypes';

export const JUDGE_SIGNATURE_ITEM_PREFIX = 'collect-judge-signature:';

/**
 * MYK9-3254 (owner, 2026-12-21): a judge's initials are collected once per judge per day, so the
 * list holds ONE row for each assigned judge and trial date, counted once, however many of that
 * judge's classes are complete. The row opens Finish at that judge's day, where each class is
 * listed. A class with no judge or no date has no day to share, so it keeps its own row.
 */
export function withJudgeDaySignatureItems(
  items: readonly SecretaryCockpitAttention[],
  context: {
    showId: string;
    registryId: string;
    classes: readonly SecretaryCockpitClass[];
    trials: readonly SecretaryCockpitTrial[];
  }
): SecretaryCockpitAttention[] {
  const days = new Map<string, SecretaryCockpitAttention[]>();
  for (const item of items) {
    const key = item.judgeDayKey;
    if (!key || key.startsWith('class:') || !item.id.startsWith(JUDGE_SIGNATURE_ITEM_PREFIX)) {
      continue;
    }
    days.set(key, [...(days.get(key) ?? []), item]);
  }
  if (days.size === 0) return [...items];

  const classById = new Map(context.classes.map(cls => [cls.id, cls]));
  // Class names unique across the whole show (a repeated name carries its trial), so a judge with
  // no name is told apart by a class they judged, in the same words the list uses for classes.
  const classNameById = attentionClassNames(
    context.classes,
    buildCockpitClassLabelResolver(context.classes),
    new Map(
      context.trials.map(trial => [
        trial.id,
        formatTrialLabel({ name: trial.name, trialNumber: trial.number }),
      ])
    )
  );
  const trialById = new Map(context.trials.map(trial => [trial.id, trial]));
  const written = new Set<string>();
  const result: SecretaryCockpitAttention[] = [];
  for (const item of items) {
    const key = item.judgeDayKey;
    const members = key ? days.get(key) : undefined;
    if (!key || !members) {
      result.push(item);
      continue;
    }
    if (written.has(key)) continue;
    written.add(key);
    const first = members[0]!;
    const cls = first.classId ? classById.get(first.classId) : undefined;
    const trial = cls ? trialById.get(cls.trialId) : undefined;
    // A mixed-registry show asks each judge for what their own registry requires (initials for
    // AKC, a signature elsewhere), as the per-class items did.
    const wording = judgeSignOffWording(cls?.registryId ?? context.registryId);
    const classIds = members.flatMap(member => (member.classId ? [member.classId] : []));
    const memberClasses = classIds.flatMap(classId => classById.get(classId) ?? []);
    const detail = [
      judgeOfDay(memberClasses, classNameById),
      trial ? formatJudgeDayDate(trial.date) : '',
    ]
      .filter(Boolean)
      .join(', ');
    const count = classIds.length;
    const id = `${JUDGE_SIGNATURE_ITEM_PREFIX}day:${key}`;
    const row: SecretaryCockpitAttention = { ...first };
    delete row.classId;
    result.push({
      ...row,
      id,
      dedupeKey: id,
      classIds,
      label: detail ? `${wording.actionLabel}: ${detail}` : wording.actionLabel,
      reason: `${count} completed ${count === 1 ? 'class' : 'classes'} judged that day`,
      destination: { kind: 'href', href: getJudgeDayHref(context.showId, key) },
      destinationName: 'Finish',
    });
  }
  return result;
}

/**
 * Who the day's row is about: the judge's name from any class of the day (names replicate apart
 * from assignments; "TBD" is no name). With none, the day's first class names it, and class names
 * are unique across the show, so two unnamed judges on one date never share a label or link name.
 */
function judgeOfDay(
  classes: readonly SecretaryCockpitClass[],
  classNameById: ReadonlyMap<string, string>
): string {
  const named = classes.find(cls => !isUnsetJudgeName(cls.judgeName))?.judgeName?.trim();
  if (named) return named;
  const first = classes[0];
  if (!first) return '';
  const name = classNameById.get(first.id) ?? first.name;
  return classes.length === 1
    ? `judge of ${name}`
    : `judge of ${name} and ${classes.length - 1} more`;
}

/**
 * The show-level "N classes need judge's initials" item counts the same classes that each carry a
 * "Collect judge's initials" item, so the strip would count one problem twice (MYK9-1727). It is
 * dropped only when every class it counts (on any day) has its own item among THESE candidates,
 * so a day filter that hides some of those classes keeps the show-level item.
 */
export function withoutCoveredSignatureItem(
  candidates: readonly SecretaryCockpitAttention[],
  allClasses: readonly SecretaryCockpitClass[]
): readonly SecretaryCockpitAttention[] {
  const showLevel = candidates.find(item => item.id === 'classes-needing-signature');
  if (!showLevel) return candidates;
  // Only an item as visible as the show-level one may stand in for it: a folded strip names
  // blockers, so a grey class item would hide the reminder (MYK9-2968).
  const listed = new Set(
    candidates
      .filter(
        item => item.id.startsWith('collect-judge-signature:') && item.kind === showLevel.kind
      )
      .map(item => item.classId)
  );
  const covered = allClasses
    .filter(cls => cls.wrapUpStatus === SHOW_MAP_WRAP_UP_STATUS.NEEDS_JUDGE_SIGNATURE)
    .every(cls => listed.has(cls.id));
  return covered ? candidates.filter(item => item.id !== 'classes-needing-signature') : candidates;
}
