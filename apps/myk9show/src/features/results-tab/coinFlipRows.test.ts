import { describe, expect, it } from 'vitest';

import type { ResultsEntryRow } from './buildResultsClassRows';
import type { ResultsClassPhase } from './resultsNextAction';
import { coinFlipAction, deriveClassTies, hasRecordedTie, hasUnresolvedTie } from './coinFlipRows';

const dog = (id: string, fields: Partial<ResultsEntryRow> = {}): ResultsEntryRow => ({
  entryId: id,
  armband: id.replace(/\D/g, '') || '1',
  dogName: `Dog ${id}`,
  handlerName: '',
  placement: null,
  resultLabel: 'Q',
  qualified: true,
  timeLabel: '',
  elementTimeLabel: '',
  faults: 0,
  scored: true,
  pointsEarned: null,
  timeSeconds: 40,
  placementTie: null,
  placementTiebreak: null,
  ...fields,
});

const unresolved = (id: string, fields: Partial<ResultsEntryRow> = {}) =>
  dog(id, { placementTie: 'unresolved', ...fields });

describe('deriveClassTies', () => {
  it('groups dogs with the same faults and time, with the place they share', () => {
    const groups = deriveClassTies(
      [
        unresolved('a1', { placement: 1 }),
        unresolved('a2', { placement: 2 }),
        unresolved('b3', { placement: 3, faults: 1, timeSeconds: 50 }),
        unresolved('b4', { placement: 4, faults: 1, timeSeconds: 50 }),
        dog('c5', { placement: 5, faults: 2 }),
      ],
      false,
      true
    );
    expect(groups.map(group => [group.rank, group.entries.map(e => e.entryId)])).toEqual([
      [1, ['a1', 'a2']],
      [3, ['b3', 'b4']],
    ]);
    expect(groups.every(group => !group.byPoints)).toBe(true);
  });

  // MYK9-3790: a held dog carries no placement, but the tie is still for the place it ran to.
  it.each([
    ['the first dog of the tie is held', [null, 2]],
    ['the whole tie is held', [null, null]],
  ])('keeps the rank when %s', (_, [first, second]) => {
    const groups = deriveClassTies(
      [
        dog('w1', { placement: 1, timeSeconds: 20 }),
        unresolved('a2', { placement: first ?? null }),
        unresolved('a3', { placement: second ?? null }),
        dog('n4', { qualified: false, faults: 0, timeSeconds: 1 }),
      ],
      false,
      true
    );
    expect(groups.map(group => group.rank)).toEqual([2]);
  });

  it('at an ordinary show, same faults and time with different points is ONE group', () => {
    const groups = deriveClassTies(
      [
        unresolved('a1', { placement: 1, pointsEarned: 90 }),
        unresolved('a2', { placement: 2, pointsEarned: 75 }),
      ],
      false,
      true
    );
    expect(groups).toHaveLength(1);
    expect(groups[0]?.entries).toHaveLength(2);
  });

  it('at nationals, same points and time with different faults is ONE group', () => {
    const groups = deriveClassTies(
      [
        unresolved('a1', { placement: 1, pointsEarned: 90, faults: 0 }),
        unresolved('a2', { placement: 2, pointsEarned: 90, faults: 2 }),
      ],
      true,
      true
    );
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ rank: 1, byPoints: true });
  });

  it('at nationals, the same faults and time with different points are separate groups', () => {
    const groups = deriveClassTies(
      [
        unresolved('a1', { placement: 1, pointsEarned: 90 }),
        unresolved('a2', { placement: 2, pointsEarned: 90 }),
        unresolved('b3', { placement: 3, pointsEarned: 80 }),
        unresolved('b4', { placement: 4, pointsEarned: 80 }),
      ],
      true,
      true
    );
    expect(groups.map(group => group.rank)).toEqual([1, 3]);
  });

  it('keeps a tie straddling 4th as one group of every dog the server marked', () => {
    const groups = deriveClassTies(
      [
        dog('a1', { placement: 1, timeSeconds: 10 }),
        dog('a2', { placement: 2, timeSeconds: 11 }),
        unresolved('t3', { placement: 3 }),
        unresolved('t4', { placement: 4 }),
        unresolved('t5', { placement: 5 }),
      ],
      false,
      true
    );
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ rank: 3 });
    expect(groups[0]?.entries.map(e => e.entryId)).toEqual(['t3', 't4', 't5']);
  });

  it('does not offer a shared tie below 4th, nor a dog that is not rank-eligible', () => {
    const groups = deriveClassTies(
      [
        dog('s5', { placement: 5, placementTie: 'shared' }),
        dog('s6', { placement: 5, placementTie: 'shared' }),
        unresolved('nq', { qualified: false, resultLabel: 'NQ' }),
        unresolved('open', { scored: false }),
      ],
      false,
      true
    );
    expect(groups).toEqual([]);
  });

  it('treats a missing score or time as its own value, like the server', () => {
    const groups = deriveClassTies(
      [
        unresolved('a1', { placement: 1, timeSeconds: null }),
        unresolved('a2', { placement: 2, timeSeconds: null }),
        unresolved('b3', { placement: 3, timeSeconds: 0 }),
      ],
      false,
      true
    );
    expect(groups.map(group => group.entries.map(e => e.entryId))).toEqual([['a1', 'a2'], ['b3']]);
  });
});

describe('deriveClassTies before the show row is read', () => {
  it('offers no group while the ranking key is unknown', () => {
    expect(deriveClassTies([unresolved('a1', { placement: 1 })], null, true)).toEqual([]);
  });
});

describe('hasUnresolvedTie', () => {
  it('is true only while a ribbon tie is unresolved', () => {
    expect(hasUnresolvedTie([dog('a'), unresolved('b')])).toBe(true);
    expect(hasUnresolvedTie([dog('a'), dog('b', { placementTie: 'shared' })])).toBe(false);
    expect(hasUnresolvedTie([])).toBe(false);
  });
});

describe('recorded flips', () => {
  const recorded = (id: string, tiebreak: number, fields: Partial<ResultsEntryRow> = {}) =>
    dog(id, { placementTiebreak: tiebreak, ...fields });

  it('offers a resolved tie, in the recorded order, so a wrong winner can be corrected', () => {
    const entries = [
      recorded('a1', 2, { placement: 2 }),
      recorded('a2', 1, { placement: 1 }),
      dog('c3', { placement: 3, faults: 2 }),
    ];
    expect(hasUnresolvedTie(entries)).toBe(false);
    expect(hasRecordedTie(entries)).toBe(true);
    const groups = deriveClassTies(entries, false, true);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ rank: 1, recorded: true });
    expect(groups[0]?.entries.map(e => e.entryId)).toEqual(['a2', 'a1']);
  });

  it('lists an unresolved tie alongside a recorded one, each marked for what it is', () => {
    const groups = deriveClassTies(
      [
        recorded('a1', 1, { placement: 1 }),
        recorded('a2', 2, { placement: 2 }),
        unresolved('b3', { placement: 3, faults: 1 }),
        unresolved('b4', { placement: 4, faults: 1 }),
      ],
      false,
      true
    );
    expect(groups.map(g => [g.rank, g.recorded])).toEqual([
      [1, true],
      [3, false],
    ]);
  });

  it('a class with no recorded order has nothing to change', () => {
    expect(hasRecordedTie([dog('a1'), unresolved('a2')])).toBe(false);
  });
});

/** MYK9-1473: a recorded flip can be changed until the results are released. */
describe('coinFlipAction', () => {
  const recorded = [dog('d1', { placementTiebreak: 1 }), dog('d2', { placementTiebreak: 2 })];
  const RELEASED = '2026-10-10T16:00:00Z';
  const classRow = (
    phase: ResultsClassPhase,
    releasedAt: string | null,
    tieEntries: readonly ResultsEntryRow[] = recorded
  ) => ({ phase, releasedAt, tieEntries });

  it('records a flip a tied class still owes', () => {
    expect(
      coinFlipAction(classRow('needs-coin-flip', null, [unresolved('d1'), unresolved('d2')]))
    ).toBe('record');
  });

  it('offers to change a recorded flip on an unchecked or a checked class that is not released', () => {
    expect(coinFlipAction(classRow('needs-checking', null))).toBe('change');
    expect(coinFlipAction(classRow('ready-to-release', null))).toBe('change');
  });

  it('offers no change once the results are released, whatever the phase', () => {
    expect(coinFlipAction(classRow('ready-to-release', RELEASED))).toBeNull();
    expect(coinFlipAction(classRow('needs-checking', RELEASED))).toBeNull();
    expect(coinFlipAction(classRow('released', RELEASED))).toBeNull();
  });

  it('offers no change when nothing was flipped, or before the class is complete', () => {
    expect(coinFlipAction(classRow('ready-to-release', null, [dog('d1'), dog('d2')]))).toBeNull();
    expect(coinFlipAction(classRow('in-ring', null))).toBeNull();
    expect(coinFlipAction(null)).toBeNull();
  });
});
