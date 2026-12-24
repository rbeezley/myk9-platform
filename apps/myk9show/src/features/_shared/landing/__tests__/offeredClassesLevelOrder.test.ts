import { describe, expect, it } from 'vitest';
import { fromAny } from '@total-typescript/shoehorn';
import type { Show } from '@/types/show-types';
import { buildOfferedClasses } from '../offeredClasses';

function levelsFor(registryId: string | null, levels: string[]): string[] {
  const show = fromAny<Show, unknown>({
    trials: [
      {
        id: 't1',
        name: 'Trial 1',
        registryId,
        classes: levels.map((level, index) => ({
          id: `c${index}`,
          element: 'Container',
          level,
        })),
      },
    ],
  });
  return buildOfferedClasses(show)[0]?.elements[0]?.levels.map(l => l.level) ?? [];
}

// MYK9-3482: the public page listed each element's levels in whatever order the rows arrived.
describe('offered class levels', () => {
  it('follow the AKC progression, whatever order the classes arrive in', () => {
    expect(levelsFor('AKC', ['Master', 'Advanced', 'Novice', 'Excellent'])).toEqual([
      'Novice',
      'Advanced',
      'Excellent',
      'Master',
    ]);
  });

  it("follow the trial's own registry", () => {
    expect(levelsFor('UKC', ['Master', 'Superior', 'Novice', 'Elite', 'Advanced'])).toEqual([
      'Novice',
      'Advanced',
      'Superior',
      'Master',
      'Elite',
    ]);
  });

  it('put levels the registry does not know last, in the order they arrived', () => {
    expect(levelsFor('AKC', ['Zeta', 'Master', 'Alpha', 'Novice'])).toEqual([
      'Novice',
      'Master',
      'Zeta',
      'Alpha',
    ]);
  });
});
