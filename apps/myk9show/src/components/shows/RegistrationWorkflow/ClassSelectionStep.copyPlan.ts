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
      const candidate = { element: group.element, fee: group.fee, level };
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
      .map(level => ({ element: group.element, fee: group.fee, level }))
  );
}

function pickMatch(candidates: Candidate[] | undefined, source: Candidate): Candidate | null {
  if (!candidates || candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0] ?? null;
  // Twin classes (same element, level and division, told apart only by name) carry a
  // disambiguated label; use it, and refuse to guess when it does not settle it.
  const sameLabel = candidates.filter(c => c.level.displayLabel === source.level.displayLabel);
  return sameLabel.length === 1 ? (sameLabel[0] ?? null) : null;
}

function classify(
  trialId: string,
  target: Candidate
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
  if (level.isRegistrationBlocked) {
    return skip(
      'ineligible',
      level.registrationGuidance || 'This dog cannot be entered in this class yet.'
    );
  }
  if (level.isFull) {
    return skip(
      'full',
      level.allowsWaitlist === false
        ? level.fullReason || 'This class is full.'
        : 'Full. Join the waitlist from the class list if you want a spot.'
    );
  }
  return { addition: { trialId, classId: level.classId, fee: target.fee, label } };
}

export function planCopy(params: {
  sourceTrialId: string;
  targetTrialIds: readonly string[];
  groupsByTrial: ReadonlyMap<string, readonly ElementGroup[]>;
}): CopyPlan {
  const { sourceTrialId, targetTrialIds, groupsByTrial } = params;
  const sources = sourceClasses(groupsByTrial.get(sourceTrialId) ?? []);
  const plan: CopyPlan = { additions: [], skipped: [], alreadySelected: 0 };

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
        plan.skipped.push(
          candidates && candidates.length > 1
            ? {
                trialId,
                label,
                kind: 'ambiguous',
                reason: 'More than one class here matches, so pick it yourself.',
              }
            : { trialId, label, kind: 'not-offered', reason: 'Not offered in this trial.' }
        );
        continue;
      }
      const result = classify(trialId, target);
      if ('addition' in result) plan.additions.push(result.addition);
      else if ('skip' in result) plan.skipped.push(result.skip);
      else plan.alreadySelected += 1;
    }
  }
  return plan;
}
