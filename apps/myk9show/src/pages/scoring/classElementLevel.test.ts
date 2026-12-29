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
    ['Rally Novice', undefined, 'Rally Novice', 'Novice'],
    // ASCA Vehicle is not in the element list; its level is still read from the name.
    ['Vehicle Novice', '1', 'Vehicle Novice', 'Novice'],
    ['Vehicle Open', '1', 'Vehicle Open', 'Open'],
    ['Vehicle Advanced', '1', 'Vehicle Advanced', 'Advanced'],
    ['Vehicle Excellent A', '1', 'Vehicle Excellent A', 'Excellent A'],
  ])('reads "%s" with stored level %s', (name, level, element, expected) => {
    const cls = { name, level } as Parameters<typeof classElementLevel>[0];
    expect(classElementLevel(cls)).toEqual({ element, level: expected });
  });
});
