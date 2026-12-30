/**
 * The classes a dog may not hold together in one trial.
 *
 * MYK9-3686, ASCA Scent Detection §5.2.6 (and §6.2.6, §7.2.6, §8.2.4): no Level C class with a
 * class of a different level.
 *
 * MYK9-3826, UKC Official Nosework Rulebook Ch. 1 §13: not both sections of one class, not two A
 * sections in one element, and not a B section of a higher level with an A section of a lower one
 * in that element. Handler Discrimination counts as an element.
 *
 * This marks the classes a dog can no longer take, given what it has picked, entered, waits for or
 * put in the draw. The server refuses the same pairs.
 */
import { resolveConfiguredRegistryId } from '@/features/registries';
import type { ElementGroup, LevelInfo } from './ClassSelectionStep.types';

interface Held {
  element: string;
  level: LevelInfo;
}

/** Why the two cannot both be held, or null when they can. */
type PairRule = (a: Held, b: Held) => string | null;

const norm = (value: string | undefined): string => value?.trim().toLowerCase() ?? '';

const ascaRule: PairRule = (a, b) =>
  (norm(a.level.section) === 'c' || norm(b.level.section) === 'c') &&
  norm(a.level.level) !== norm(b.level.level)
    ? 'ASCA does not allow a Level C class with another level in the same trial.'
    : null;

/** Handler Discrimination calls its third level Excellent. */
const UKC_RANK: Record<string, number> = {
  novice: 1,
  advanced: 2,
  superior: 3,
  excellent: 3,
  master: 4,
  elite: 5,
};

const ukcRule: PairRule = (a, b) => {
  const sections = [norm(a.level.section), norm(b.level.section)];
  if (norm(a.element) !== norm(b.element) || !sections.every(s => s === 'a' || s === 'b')) {
    return null;
  }
  if (norm(a.level.level) === norm(b.level.level)) {
    return 'UKC allows only one section, A or B, of a class in a trial.';
  }
  if (sections.every(s => s === 'a')) {
    return 'UKC does not allow two A section classes of one element in a trial.';
  }
  if (sections.every(s => s === 'b')) return null;
  const [sectionA, sectionB] = sections[0] === 'a' ? [a, b] : [b, a];
  const rank = (held: Held): number => UKC_RANK[norm(held.level.level)] ?? 0;
  return rank(sectionB) > rank(sectionA)
    ? 'UKC does not allow a B section class above an A section class of one element in a trial.'
    : null;
};

const RULES: Partial<Record<string, PairRule>> = { ASCA: ascaRule, UKC: ukcRule };

export function withClassMixConflicts(
  registryId: string | null | undefined,
  groups: ElementGroup[],
  isWaitingOrDrawn: (classId: string) => boolean = () => false
): ElementGroup[] {
  const rule = RULES[resolveConfiguredRegistryId(registryId) ?? ''];
  if (!rule) return groups;
  const held: Held[] = groups.flatMap(group =>
    group.levels
      .filter(
        level => level.isSelected || level.isAlreadyEntered || isWaitingOrDrawn(level.classId)
      )
      .map(level => ({ element: group.element, level }))
  );
  if (held.length === 0) return groups;

  return groups.map(group => ({
    ...group,
    levels: group.levels.map(level => {
      if (level.isAlreadyEntered) return level;
      for (const other of held) {
        if (other.level.classId === level.classId) continue;
        const reason = rule({ element: group.element, level }, other);
        if (!reason) continue;
        const name = [other.element, other.level.displayLabel].filter(Boolean).join(' ');
        return { ...level, conflictReason: `${reason} Not with ${name}.` };
      }
      return level;
    }),
  }));
}
