import { describe, expect, it } from 'vitest';
import { applyLocalPlacements, type OverlayEntry } from './applyLocalPlacements';
import { EMPTY_STATE, type LocalPlacementState } from './localPlacementStore';

function entry(id: string, patch: Partial<OverlayEntry> = {}): OverlayEntry {
  return {
    id,
    classId: 'class-1',
    armband: id.toUpperCase(),
    dogName: `Dog ${id}`,
    className: 'Container Novice',
    timed: true,
    ruleKnown: true,
    entryStatus: 'confirmed',
    isScored: true,
    resultStatus: 'qualified',
    faults: 0,
    points: null,
    time: 30,
    tiebreak: null,
    ...patch,
  };
}

const placed = (result: ReturnType<typeof applyLocalPlacements>, id: string) => {
  const p = result.placements.get(id);
  return [p?.placement ?? null, p?.tie ?? null];
};

const offline = (
  unsynced: string[],
  state: LocalPlacementState = EMPTY_STATE,
  offlineNow = true
) => ({
  unsyncedIds: new Set(unsynced),
  offline: offlineNow,
  isNationals: false,
  state,
});

describe('applyLocalPlacements (MYK9-3130)', () => {
  it('places a class holding an unsent score when there is no connection', () => {
    const result = applyLocalPlacements(
      [entry('a', { time: 40 }), entry('b', { time: 20 })],
      offline(['a'])
    );
    expect(placed(result, 'a')).toEqual([2, null]);
    expect(placed(result, 'b')).toEqual([1, null]);
    expect(result.snapshots['class-1']?.entries.b).toEqual({
      placement: 1,
      tie: null,
      label: 'Armband B, Dog b',
    });
  });

  it('leaves the server placements alone when connected, and in a class with nothing unsent', () => {
    const server = [entry('a'), entry('b', { classId: 'class-2' })];
    expect(applyLocalPlacements(server, offline(['a'], EMPTY_STATE, false)).placements.size).toBe(
      0
    );
    const result = applyLocalPlacements(server, offline(['b']));
    expect(result.placements.has('a')).toBe(false);
    expect(result.placements.has('b')).toBe(true);
  });

  it('keeps showing the laptop placements while a snapshot waits, without replacing the snapshot', () => {
    const state: LocalPlacementState = {
      ...EMPTY_STATE,
      snapshots: { 'class-1': { classId: 'class-1', className: 'x', entries: {} } },
    };
    const result = applyLocalPlacements([entry('a', { time: 10 })], offline([], state, false));
    expect(placed(result, 'a')).toEqual([1, null]);
    expect(result.snapshots).toEqual({});
  });

  it('does not place a class while a dog it still owes a run is not accounted for', () => {
    const result = applyLocalPlacements(
      [entry('a'), entry('b', { isScored: false, resultStatus: 'pending' })],
      offline(['a'])
    );
    expect(placed(result, 'a')).toEqual([null, null]);
    expect(placed(result, 'b')).toEqual([null, null]);
  });

  it('places a class once the others are scratched, absent or excused', () => {
    const result = applyLocalPlacements(
      [
        entry('a'),
        entry('b', { entryStatus: 'scratched', isScored: false, resultStatus: 'pending' }),
        entry('c', { resultStatus: 'absent' }),
        entry('d', { resultStatus: 'excused' }),
      ],
      offline(['a'])
    );
    expect(placed(result, 'a')).toEqual([1, null]);
    expect(placed(result, 'c')).toEqual([null, null]);
  });

  it('marks an exact tie unresolved, since a coin flip needs a connection', () => {
    const tied = [entry('a'), entry('b')];
    const unresolved = applyLocalPlacements(tied, offline(['a']));
    expect(placed(unresolved, 'a')).toEqual([1, 'unresolved']);
    expect(placed(unresolved, 'b')).toEqual([2, 'unresolved']);
  });

  it('does not rank a withdrawn or absent dog', () => {
    const result = applyLocalPlacements(
      [
        entry('a'),
        entry('b', { resultStatus: 'absent' }),
        entry('c', { resultStatus: 'withdrawn' }),
      ],
      offline(['a'])
    );
    expect(placed(result, 'a')).toEqual([1, null]);
    expect(placed(result, 'b')).toEqual([null, null]);
    expect(placed(result, 'c')).toEqual([null, null]);
  });

  it('ranks an Obedience Qualified with no time (untimed discipline)', () => {
    const result = applyLocalPlacements([entry('a', { time: 0, timed: false })], offline(['a']));
    expect(placed(result, 'a')).toEqual([1, null]);
  });

  it('does not place a class whose ranking rule could not be read on this device', () => {
    const result = applyLocalPlacements(
      [entry('a', { ruleKnown: false }), entry('b')],
      offline(['a'])
    );
    // No placements at all, so no old winners stay on screen or on a printed sheet.
    expect(placed(result, 'a')).toEqual([null, null]);
    expect(placed(result, 'b')).toEqual([null, null]);
    expect(result.snapshots).toEqual({});
  });

  it('records no snapshot for a class that is still incomplete, so nothing false is compared later', () => {
    const result = applyLocalPlacements(
      [
        entry('a'),
        entry('b', { isScored: false, resultStatus: 'pending', entryStatus: 'confirmed' }),
      ],
      offline(['a'])
    );
    expect(placed(result, 'a')).toEqual([null, null]);
    expect(result.snapshots).toEqual({});
  });

  it('reports a class that stopped being complete while its snapshot waits (MYK9-3162)', () => {
    const waiting: LocalPlacementState = {
      ...EMPTY_STATE,
      snapshots: { 'class-1': { classId: 'class-1', className: 'Container Novice', entries: {} } },
    };
    const reopened = applyLocalPlacements(
      [
        entry('a'),
        entry('b', { isScored: false, resultStatus: 'pending', entryStatus: 'confirmed' }),
      ],
      offline(['a'], waiting)
    );
    expect(reopened.reopened).toEqual(['class-1']);
    const complete = applyLocalPlacements(
      [entry('a'), entry('b', { time: 20 })],
      offline(['a'], waiting)
    );
    expect(complete.reopened).toEqual([]);
  });
});
