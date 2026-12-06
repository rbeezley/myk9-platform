import { describe, expect, it } from 'vitest';
import { ordinalPlace, unresolvedTieLabel, unresolvedTieRanks } from './unresolvedTie';

describe('unresolvedTieLabel', () => {
  it('words the tie with its place and the flip it needs', () => {
    expect(unresolvedTieLabel(1)).toBe('Tied for 1st · coin flip needed');
    expect(unresolvedTieLabel(3)).toBe('Tied for 3rd · coin flip needed');
  });
  it('ordinals handle the teens', () => {
    expect(ordinalPlace(11)).toBe('11th');
    expect(ordinalPlace(22)).toBe('22nd');
  });
});

describe('unresolvedTieRanks', () => {
  // `key` is "faults|time" for the ordinary-show cases below.
  const dog = (id: string, placement: number | null, tie: string | null, key: string) => {
    const [faults, time] = key.split('|').map(Number);
    return { id, placement, placementTie: tie, faults, points: null, time };
  };

  it('ranks both dogs of an unresolved tie at the best place they hold', () => {
    const ranks = unresolvedTieRanks([
      dog('a', 1, 'unresolved', '0|45'),
      dog('b', 2, 'unresolved', '0|45'),
      dog('c', 3, null, '1|40'),
    ]);
    expect(ranks.get('a')).toBe(1);
    expect(ranks.get('b')).toBe(1);
    expect(ranks.has('c')).toBe(false);
  });

  it('keeps two separate ties separate', () => {
    const ranks = unresolvedTieRanks([
      dog('a', 1, 'unresolved', '0|45'),
      dog('b', 2, 'unresolved', '0|45'),
      dog('c', 3, 'unresolved', '2|45'),
      dog('d', 4, 'unresolved', '2|45'),
    ]);
    expect([...ranks.values()]).toEqual([1, 1, 3, 3]);
  });

  it('shows nothing once the flip is recorded (the marker is gone)', () => {
    expect(unresolvedTieRanks([dog('a', 1, null, '0|45'), dog('b', 2, null, '0|45')]).size).toBe(0);
  });

  it('keeps a nationals tie together when the unused faults differ', () => {
    const pts = (id: string, placement: number, faults: number) => ({
      id,
      placement,
      placementTie: 'unresolved',
      faults,
      points: 120,
      time: 45,
    });
    const ranks = unresolvedTieRanks([pts('a', 1, 0), pts('b', 2, 1)]);
    expect([...ranks.values()]).toEqual([1, 1]);
  });

  it('ignores a shared tie, which needs no flip', () => {
    expect(
      unresolvedTieRanks([dog('a', 5, 'shared', '0|50'), dog('b', 5, 'shared', '0|50')]).size
    ).toBe(0);
  });
});
