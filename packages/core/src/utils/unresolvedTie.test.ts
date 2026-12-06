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
  const dog = (id: string, placement: number | null, tie: string | null, scoreKey: string) => ({
    id,
    placement,
    placementTie: tie,
    scoreKey,
  });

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
      dog('a', 1, 'unresolved', 'x'),
      dog('b', 2, 'unresolved', 'x'),
      dog('c', 3, 'unresolved', 'y'),
      dog('d', 4, 'unresolved', 'y'),
    ]);
    expect([...ranks.values()]).toEqual([1, 1, 3, 3]);
  });

  it('shows nothing once the flip is recorded (the marker is gone)', () => {
    expect(unresolvedTieRanks([dog('a', 1, null, '0|45'), dog('b', 2, null, '0|45')]).size).toBe(0);
  });

  it('ignores a shared tie, which needs no flip', () => {
    expect(unresolvedTieRanks([dog('a', 5, 'shared', 'k'), dog('b', 5, 'shared', 'k')]).size).toBe(
      0
    );
  });
});
