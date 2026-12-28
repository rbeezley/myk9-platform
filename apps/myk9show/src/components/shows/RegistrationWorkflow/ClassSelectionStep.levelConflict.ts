/**
 * MYK9-3686: ASCA Scent Detection §5.2.6 (and §6.2.6, §7.2.6, §8.2.4): a dog may not compete in a
 * Level C class and a class of a different level in one trial. This marks the classes a dog can no
 * longer take, given what it has picked, entered, waits for or put in the draw. The server refuses
 * the same pairs.
 */
import { resolveConfiguredRegistryId } from '@/features/registries';
import type { ElementGroup, LevelInfo } from './ClassSelectionStep.types';

const isLevelC = (level: LevelInfo): boolean => level.section?.trim().toUpperCase() === 'C';

const conflicts = (a: LevelInfo, b: LevelInfo): boolean =>
  (isLevelC(a) || isLevelC(b)) && a.level.trim().toLowerCase() !== b.level.trim().toLowerCase();

export function withAscaLevelCConflicts(
  registryId: string | null | undefined,
  groups: ElementGroup[],
  isWaitingOrDrawn: (classId: string) => boolean = () => false
): ElementGroup[] {
  if (resolveConfiguredRegistryId(registryId) !== 'ASCA') return groups;
  const held = groups.flatMap(group =>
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
      const other = held.find(h => conflicts(h.level, level));
      if (!other || level.isAlreadyEntered) return level;
      const name = [other.element, other.level.displayLabel].filter(Boolean).join(' ');
      return {
        ...level,
        conflictReason: `ASCA does not allow a Level C class with another level in the same trial. Not with ${name}.`,
      };
    }),
  }));
}
