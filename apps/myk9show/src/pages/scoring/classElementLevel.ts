import type { ReplicatedClass } from '@/services/replication/ReplicatedClassesTable';

const ELEMENTS = ['Container', 'Interior', 'Exterior', 'Buried', 'Handler Discrimination', 'Elite'];

/**
 * A class's element and level, for every sheet that shows or limits by them (ringside and
 * the desk, MYK9-3719). The name's level ("Novice A") is kept while it agrees with the
 * stored level; when they differ, the stored level wins.
 */
export function classElementLevel(cls: Pick<ReplicatedClass, 'name' | 'level'>): {
  element: string | undefined;
  level: string | undefined;
} {
  const parts = cls.name.split(' ');
  const element = ELEMENTS.find(el => cls.name.includes(el));
  const named = element ? cls.name.replace(element, '').trim() : '';
  const stored = cls.level;
  const agrees = !!named && (!stored || named.toLowerCase().includes(stored.toLowerCase()));
  return {
    element: element ?? (cls.name || parts[0]),
    level: (agrees ? named : stored) || parts[1],
  };
}
