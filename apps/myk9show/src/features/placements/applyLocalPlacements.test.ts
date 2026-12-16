import { describe, expect, it } from 'vitest';
import { applyLocalPlacements, type OverlayEntry } from './applyLocalPlacements';
import { EMPTY_STATE, scoreSignature, type LocalPlacementState } from './localPlacementStore';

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

  it('marks an exact tie unresolved until a flip is recorded, then orders by the flip', () => {
    const tied = [entry('a'), entry('b')];
    const unresolved = applyLocalPlacements(tied, offline(['a']));
    expect(placed(unresolved, 'a')).toEqual([1, 'unresolved']);
    expect(placed(unresolved, 'b')).toEqual([2, 'unresolved']);

    const scores = {
      a: scoreSignature({ faults: 0, points: null, time: 30 }),
      b: scoreSignature({ faults: 0, points: null, time: 30 }),
    };
    const state: LocalPlacementState = {
      ...EMPTY_STATE,
      flips: [
        {
          classId: 'class-1',
          trialId: 't',
          className: 'x',
          orders: [{ entryIds: ['b', 'a'], scores }],
        },
      ],
    };
    const flipped = applyLocalPlacements(tied, offline([], state, false));
    expect(placed(flipped, 'a')).toEqual([2, null]);
    expect(placed(flipped, 'b')).toEqual([1, null]);
    expect(flipped.placements.get('b')?.tiebreak).toBe(1);
  });

  it('voids a flip when a tied score changed after it was recorded', () => {
    const scores = {
      a: scoreSignature({ faults: 0, points: null, time: 30 }),
      b: scoreSignature({ faults: 0, points: null, time: 30 }),
    };
    const state: LocalPlacementState = {
      ...EMPTY_STATE,
      flips: [
        {
          classId: 'class-1',
          trialId: 't',
          className: 'x',
          orders: [{ entryIds: ['b', 'a'], scores }],
        },
      ],
    };
    const changed = applyLocalPlacements(
      [entry('a', { time: 31 }), entry('b')],
      offline([], state, false)
    );
    expect(placed(changed, 'a')).toEqual([2, null]);
    expect(placed(changed, 'b')).toEqual([1, null]);
    expect(changed.placements.get('a')?.tiebreak).toBeNull();
    expect(changed.placements.get('b')?.tiebreak).toBeNull();

    // Both dogs moved to the same new time: tied again, and the old order must not decide it.
    const retied = applyLocalPlacements(
      [entry('a', { time: 31 }), entry('b', { time: 31 })],
      offline([], state, false)
    );
    expect(placed(retied, 'a')).toEqual([1, 'unresolved']);
    expect(placed(retied, 'b')).toEqual([2, 'unresolved']);
    expect(retied.placements.get('a')?.tiebreak).toBeNull();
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

  it('freezes the snapshot once connected, even while a flip waits to be sent', () => {
    const scores = {
      a: scoreSignature({ faults: 0, points: null, time: 30 }),
      b: scoreSignature({ faults: 0, points: null, time: 30 }),
    };
    const state: LocalPlacementState = {
      ...EMPTY_STATE,
      flips: [
        {
          classId: 'class-1',
          trialId: 't',
          className: 'x',
          orders: [{ entryIds: ['b', 'a'], scores }],
        },
      ],
    };
    const offlineRun = applyLocalPlacements([entry('a'), entry('b')], offline([], state, true));
    expect(offlineRun.snapshots['class-1']).toBeDefined();
    const online = applyLocalPlacements([entry('a'), entry('b')], offline([], state, false));
    expect(online.snapshots).toEqual({});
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
});
