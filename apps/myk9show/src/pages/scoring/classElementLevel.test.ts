import { describe, it, expect } from 'vitest';
import { classElementLevel } from './classElementLevel';

describe('classElementLevel', () => {
  it.each([
    ['Container Novice A', 'Novice', 'Container', 'Novice A'],
    ['Interior Advanced', undefined, 'Interior', 'Advanced'],
    ['Interior 1', 'Advanced', 'Interior', 'Advanced'],
    ['Interior Advanced', 'Novice', 'Interior', 'Novice'],
    ['Handler Discrimination Open', 'Open', 'Handler Discrimination', 'Open'],
    ['Rally Novice', undefined, 'Rally Novice', 'Novice'],
  ])('reads "%s" with stored level %s', (name, level, element, expected) => {
    const cls = { name, level } as Parameters<typeof classElementLevel>[0];
    expect(classElementLevel(cls)).toEqual({ element, level: expected });
  });
});
