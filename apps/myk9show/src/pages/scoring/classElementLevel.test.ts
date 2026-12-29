import { describe, it, expect } from 'vitest';
import { classElementLevel } from './classElementLevel';

describe('classElementLevel', () => {
  it.each([
    ['Container Novice A', 'Novice', 'Container', 'Novice A'],
    ['Interior Advanced', undefined, 'Interior', 'Advanced'],
    ['Interior 1', 'Advanced', 'Interior', 'Advanced'],
    ['Interior Advanced', 'Novice', 'Interior', 'Novice'],
    // A stored value that is no level never hides the one in the name.
    ['Interior Novice', '1', 'Interior', 'Novice'],
    ['Interior', 'Excellent', 'Interior', 'Excellent'],
    ['Interior 1', 'B', 'Interior', '1'],
    ['Handler Discrimination Open', 'Open', 'Handler Discrimination', 'Open'],
    ['Rally Novice', undefined, 'Rally', 'Novice'],
    // ASCA Vehicle is not in the element list: the level is still read from the name,
    // and the element drops it so a header never says it twice.
    ['Vehicle Novice', 'Novice', 'Vehicle', 'Novice'],
    ['Vehicle Novice A', 'Novice', 'Vehicle', 'Novice A'],
    ['Vehicle Novice', '1', 'Vehicle', 'Novice'],
    ['Vehicle Open', '1', 'Vehicle', 'Open'],
    ['Vehicle Advanced', '1', 'Vehicle', 'Advanced'],
    ['Vehicle Excellent A', '1', 'Vehicle', 'Excellent A'],
    ['Vehicle Advanced', 'Novice', 'Vehicle', 'Novice'],
    // A name that is only a level leaves no element to repeat it.
    ['Master', 'Master', '', 'Master'],
  ])('reads "%s" with stored level %s', (name, level, element, expected) => {
    const cls = { name, level } as Parameters<typeof classElementLevel>[0];
    expect(classElementLevel(cls)).toEqual({ element, level: expected });
  });

  // Every class name the seeded sport templates can make (supabase/migrations), read with
  // the level stored, and with a stored value that is no level.
  const SEEDED: Record<string, string[]> = {
    Container: ['Novice', 'Novice A', 'Novice B', 'Open', 'Advanced', 'Excellent', 'Master A'],
    Interior: ['Novice A', 'Open', 'Advanced B', 'Superior A', 'Master B', 'Elite A'],
    Exterior: ['Novice B', 'Open', 'Excellent', 'Superior B', 'Elite B'],
    Buried: ['Novice A', 'Advanced', 'Excellent', 'Master'],
    'Handler Discrimination': ['Novice A', 'Advanced', 'Superior A', 'Master', 'Elite B'],
    Vehicle: ['Novice', 'Novice B', 'Open', 'Advanced A', 'Superior A', 'Master B', 'Elite A'],
  };

  it.each(Object.entries(SEEDED).flatMap(([element, tails]) => tails.map(t => [element, t])))(
    'splits "%s %s" into element and level, so no header repeats a word',
    (element, tail) => {
      for (const level of [tail.split(' ')[0], '1']) {
        const cls = { name: `${element} ${tail}`, level } as Parameters<
          typeof classElementLevel
        >[0];
        expect(classElementLevel(cls)).toEqual({ element, level: tail });
      }
    }
  );
});
