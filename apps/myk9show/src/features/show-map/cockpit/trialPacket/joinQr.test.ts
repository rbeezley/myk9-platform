import { describe, expect, it } from 'vitest';

import { buildJoinQr } from './joinQr';

/** A QR code's corner eye: a dark ring, a light ring, a dark 3x3 middle. */
const EYE = ['#######', '#.....#', '#.###.#', '#.###.#', '#.###.#', '#.....#', '#######'];

const block = (modules: boolean[][], top: number, left: number) =>
  EYE.map((_, row) =>
    EYE.map((__, column) => (modules[top + row]![left + column] ? '#' : '.')).join('')
  );

describe('buildJoinQr (MYK9-3705)', () => {
  it('reads a square QR code with its three corner eyes from the QR component', () => {
    const modules = buildJoinQr('j4x8p')!;
    const size = modules.length;

    expect((size - 17) % 4).toBe(0);
    expect(modules.every(row => row.length === size)).toBe(true);
    expect(block(modules, 0, 0)).toEqual(EYE);
    expect(block(modules, 0, size - 7)).toEqual(EYE);
    expect(block(modules, size - 7, 0)).toEqual(EYE);
  });

  it('differs for a different code', () => {
    expect(buildJoinQr('j4x8p')).not.toEqual(buildJoinQr('j4x8q'));
  });
});
