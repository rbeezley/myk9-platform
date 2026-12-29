import type { ReplicatedClass } from '@/services/replication/ReplicatedClassesTable';

const ELEMENTS = [
  'Container',
  'Interior',
  'Exterior',
  'Buried',
  'Handler Discrimination',
  'Vehicle',
  'Elite',
];

/** The words that make a stored value a level (the fault limits read these). */
const LEVEL_WORD = /novice|open|advanced|excellent|superior|master|elite/i;

/** A name's level and section, whatever element comes before it. */
const NAME_LEVEL = /\b(novice|open|advanced|excellent|superior|master|elite)\b.*$/i;

/**
 * A class's element and level, for every sheet that shows or limits by them (ringside and
 * the desk, MYK9-3719). The name's level ("Novice A") is kept while it agrees with the
 * stored level; when they differ, the stored level wins if it is a level, else the name's.
 */
export function classElementLevel(cls: Pick<ReplicatedClass, 'name' | 'level'>): {
  element: string | undefined;
  level: string | undefined;
} {
  const parts = cls.name.split(' ');
  const element = ELEMENTS.find(el => cls.name.includes(el));
  const named = element
    ? cls.name.replace(element, '').trim()
    : (cls.name.match(NAME_LEVEL)?.[0] ?? '');
  const stored = cls.level;
  const agrees = !!named && (!stored || named.toLowerCase().includes(stored.toLowerCase()));
  return {
    // An element outside the list is the name without its level, so no header says it twice.
    element: element ?? cls.name.replace(NAME_LEVEL, '').trim(),
    level: (agrees || !LEVEL_WORD.test(stored ?? '') ? named || stored : stored) || parts[1],
  };
}
