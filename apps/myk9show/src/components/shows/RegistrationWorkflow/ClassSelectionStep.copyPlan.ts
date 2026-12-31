/**
 * MYK9-3092: which classes "Apply to all trials" / "Same as previous trial" may copy.
 *
 * Pure planning only: it reads the chip state the step already renders (selected, already
 * entered, closed, full, registration or address blocked) and decides, for each class the
 * source trial holds for this dog, whether the matching class in a target trial can be added or
 * why not. Nothing is removed, and nothing here talks to the cart or the server, which still
 * checks capacity at submit.
 */
import type { ElementGroup, LevelInfo } from './ClassSelectionStep.types';

export type CopySkipKind =
  'not-offered' | 'ambiguous' | 'already-entered' | 'closed' | 'full' | 'ineligible' | 'failed';

export interface CopyAddition {
  trialId: string;
  /** MYK9-3430: the class it was copied from, to compare judges. */
  sourceClassId: string;
  classId: string;
  fee: number;
  label: string;
}

export interface CopySkip {
  trialId: string;
  label: string;
  kind: CopySkipKind;
  reason: string;
}

export interface CopyPlan {
  additions: CopyAddition[];
  skipped: CopySkip[];
  /** Matching classes the dog already had selected in the target, left as they were. */
  alreadySelected: number;
}

interface Candidate {
  element: string;
  fee: number;
  level: LevelInfo;
}

const norm = (value: string | undefined | null): string => (value ?? '').trim().toLowerCase();

const matchKey = (element: string, level: string, section: string | undefined): string =>
  `${norm(element)}|${norm(level)}|${norm(section)}`;

export const classCopyLabel = (element: string, level: LevelInfo): string =>
  [element, level.displayLabel].filter(Boolean).join(' ');

/** Index a trial's chips by element + level + division (the A/B section where one is used). */
function indexTrial(groups: readonly ElementGroup[]): Map<string, Candidate[]> {
  const index = new Map<string, Candidate[]>();
  for (const group of groups) {
    for (const level of group.levels) {
      const key = matchKey(group.element, level.level, level.section);
      const list = index.get(key);
      const candidate = { element: group.element, fee: level.fee ?? group.fee, level };
      if (list) list.push(candidate);
      else index.set(key, [candidate]);
    }
  }
  return index;
}

/** The classes the dog holds in the source trial, selected now or already entered. */
export function sourceClasses(groups: readonly ElementGroup[]): Candidate[] {
  return groups.flatMap(group =>
    group.levels
      .filter(level => level.isSelected || level.isAlreadyEntered)
      .map(level => ({ element: group.element, fee: level.fee ?? group.fee, level }))
  );
}

/**
 * MYK9-3149: what "Apply to all trials" copies. The picks just made in this trial; only when
 * there are none does it fall back to the classes already entered, so repeating an existing
 * trial still works. The button names the scope before the tap.
 */
export interface ApplyAllScope {
  kind: 'picks' | 'entered';
  classes: Candidate[];
}

export function applyAllScope(groups: readonly ElementGroup[]): ApplyAllScope {
  const picks = groups.flatMap(group =>
    group.levels
      .filter(level => level.isSelected && !level.isAlreadyEntered)
      .map(level => ({ element: group.element, fee: level.fee ?? group.fee, level }))
  );
  if (picks.length > 0) return { kind: 'picks', classes: picks };
  return { kind: 'entered', classes: sourceClasses(groups) };
}

/** "Add this class to 3 trials" / "Add these 2 classes to 3 trials" / "Add your 2 entered classes to 3 trials". */
export function applyAllLabel(scope: ApplyAllScope, trialCount: number): string {
  const n = scope.classes.length;
  const what =
    scope.kind === 'entered'
      ? `your ${n === 1 ? 'entered class' : `${n} entered classes`}`
      : n === 1
        ? 'this class'
        : `these ${n} classes`;
  return `Add ${what} to ${trialCount} ${trialCount === 1 ? 'trial' : 'trials'}`;
}

/** The label a class carries when no twin forced a name onto it: level and division only. */
const plainLabel = (level: LevelInfo): string =>
  level.displayLabel === '' ? '' : [level.level, level.section].filter(Boolean).join(' ');

/** True when a twin in the same trial made this class's label carry its name too. */
const isNamedTwin = (level: LevelInfo): boolean => level.displayLabel !== plainLabel(level);

function pickMatch(candidates: Candidate[] | undefined, source: Candidate): Candidate | null {
  if (!candidates || candidates.length === 0) return null;
  const label = norm(source.level.displayLabel);
  const sameLabel = candidates.filter(c => norm(c.level.displayLabel) === label);
  if (sameLabel.length === 1) return sameLabel[0] ?? null;
  if (sameLabel.length > 1) return null;
  // No label matches. A lone plain class can only stand in for a plain class: a named twin
  // ("Advanced Preliminary") must never land on its sibling just because it is the only one left.
  const [only] = candidates;
  if (candidates.length === 1 && only && !isNamedTwin(only.level) && !isNamedTwin(source.level)) {
    return only;
  }
  return null;
}

function classify(
  trialId: string,
  target: Candidate,
  sourceClassId: string
): { addition: CopyAddition } | { skip: CopySkip } | { alreadySelected: true } {
  const { level } = target;
  const label = classCopyLabel(target.element, level);
  const skip = (kind: CopySkipKind, reason: string) => ({
    skip: { trialId, label, kind, reason },
  });

  if (level.isAlreadyEntered) return skip('already-entered', 'Already entered.');
  if (level.isSelected) return { alreadySelected: true };
  if (level.isClassClosed) {
    return skip('closed', level.classClosedReason || 'This class is closed.');
  }
  if (level.conflictReason) return skip('ineligible', level.conflictReason);
  if (level.isRegistrationBlocked) {
    return skip(
      'ineligible',
      level.registrationGuidance || 'This dog cannot be entered in this class yet.'
    );
  }
  if (level.isFull) {
    return skip(
      'full',
      level.waitlistPlace
        ? 'Already on the waitlist.'
        : level.allowsWaitlist === false
          ? level.fullReason || 'This class is full.'
          : 'Full. Join the waitlist from the class list if you want a spot.'
    );
  }
  return {
    addition: { trialId, sourceClassId, classId: level.classId, fee: target.fee, label },
  };
}

function ambiguityReason(candidates: Candidate[], source: Candidate): string {
  const label = norm(source.level.displayLabel);
  return candidates.filter(c => norm(c.level.displayLabel) === label).length > 1
    ? 'More than one class here matches, so pick it yourself.'
    : 'This class is named differently here, so pick it yourself.';
}

/** One skip per trial, class and reason: two source classes can fail the same way. */
function pushSkip(plan: CopyPlan, skip: CopySkip): void {
  const duplicate = plan.skipped.some(
    k => k.trialId === skip.trialId && k.label === skip.label && k.kind === skip.kind
  );
  if (!duplicate) plan.skipped.push(skip);
}

export function planCopy(params: {
  sourceTrialId: string;
  targetTrialIds: readonly string[];
  groupsByTrial: ReadonlyMap<string, readonly ElementGroup[]>;
  /** 'current' = "Apply to all trials" scope (picks, else entered); default copies all held. */
  sourceScope?: 'held' | 'current';
}): CopyPlan {
  const { sourceTrialId, targetTrialIds, groupsByTrial, sourceScope = 'held' } = params;
  const sourceGroups = groupsByTrial.get(sourceTrialId) ?? [];
  const sources =
    sourceScope === 'current' ? applyAllScope(sourceGroups).classes : sourceClasses(sourceGroups);
  const plan: CopyPlan = { additions: [], skipped: [], alreadySelected: 0 };
  // Two source classes can resolve to one target; each target is counted once.
  const claimed = new Set<string>();

  for (const trialId of targetTrialIds) {
    if (trialId === sourceTrialId) continue;
    const index = indexTrial(groupsByTrial.get(trialId) ?? []);
    for (const source of sources) {
      const label = classCopyLabel(source.element, source.level);
      const candidates = index.get(
        matchKey(source.element, source.level.level, source.level.section)
      );
      const target = pickMatch(candidates, source);
      if (!target) {
        pushSkip(
          plan,
          candidates && candidates.length > 0
            ? { trialId, label, kind: 'ambiguous', reason: ambiguityReason(candidates, source) }
            : { trialId, label, kind: 'not-offered', reason: 'Not offered in this trial.' }
        );
        continue;
      }
      const result = classify(trialId, target, source.level.classId);
      if ('skip' in result) {
        pushSkip(plan, result.skip);
        continue;
      }
      const classId = target.level.classId;
      if (claimed.has(classId)) continue;
      claimed.add(classId);
      if ('addition' in result) plan.additions.push(result.addition);
      else plan.alreadySelected += 1;
    }
  }
  return plan;
}
