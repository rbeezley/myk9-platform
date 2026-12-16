import { beforeEach, describe, expect, it } from 'vitest';
import { applyLocalPlacements, type OverlayEntry } from './applyLocalPlacements';
import { EMPTY_STATE, scoreSignature, type LocalPlacementState } from './localPlacementStore';

function entry(id: string, patch: Partial<OverlayEntry> = {}): OverlayEntry {
  return {
    id,
    class_id: 'class-1',
    armband: id.toUpperCase(),
    is_scored: true,
    result_status: 'qualified',
    total_faults: 0,
    points_earned: null,
    search_time_seconds: 30,
    final_placement: null,
    placement_tie: null,
    placement_tiebreak: null,
    trial: { trial_type: 'Scent Work' },
    class: { name: 'Container Novice' },
    dog: { name: id, call_name: `Dog ${id}` },
    ...patch,
  };
}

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
  beforeEach(() => undefined);

  it('places a class holding an unsent score when there is no connection', () => {
    const result = applyLocalPlacements(
      [entry('a', { search_time_seconds: 40 }), entry('b', { search_time_seconds: 20 })],
      offline(['a'])
    );
    expect(result.entries.map(e => [e.id, e.final_placement])).toEqual([
      ['a', 2],
      ['b', 1],
    ]);
    expect(result.snapshots['class-1']?.entries.b).toEqual({
      placement: 1,
      tie: null,
      label: 'Armband B, Dog b',
    });
  });

  it('leaves the server placements alone when connected, and in a class with nothing unsent', () => {
    const server = [entry('a', { final_placement: 7 }), entry('b', { class_id: 'class-2' })];
    expect(applyLocalPlacements(server, offline(['a'], EMPTY_STATE, false)).entries).toEqual(
      server
    );
    expect(applyLocalPlacements(server, offline(['b'])).entries[0]?.final_placement).toBe(7);
  });

  it('keeps showing the laptop placements while a snapshot waits for the server', () => {
    const state: LocalPlacementState = {
      ...EMPTY_STATE,
      snapshots: { 'class-1': { classId: 'class-1', className: 'x', entries: {} } },
    };
    const result = applyLocalPlacements(
      [entry('a', { search_time_seconds: 10 })],
      offline([], state, false)
    );
    expect(result.entries[0]?.final_placement).toBe(1);
  });

  it('marks an exact tie unresolved until a flip is recorded, then orders by the flip', () => {
    const tied = [entry('a'), entry('b')];
    const unresolved = applyLocalPlacements(tied, offline(['a'])).entries;
    expect(unresolved.map(e => [e.final_placement, e.placement_tie])).toEqual([
      [1, 'unresolved'],
      [2, 'unresolved'],
    ]);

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
    const flipped = applyLocalPlacements(tied, offline([], state, false)).entries;
    expect(flipped.map(e => [e.id, e.final_placement, e.placement_tie])).toEqual([
      ['a', 2, null],
      ['b', 1, null],
    ]);
  });

  it('voids a flip when one of the tied scores changed after it was recorded', () => {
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
    const result = applyLocalPlacements(
      [entry('a', { search_time_seconds: 31 }), entry('b')],
      offline([], state, false)
    );
    expect(result.entries.map(e => [e.id, e.final_placement])).toEqual([
      ['a', 2],
      ['b', 1],
    ]);
  });

  it('does not rank a withdrawn or absent dog, nor an unscored one', () => {
    const result = applyLocalPlacements(
      [
        entry('a'),
        entry('b', { result_status: 'absent' }),
        entry('c', { is_scored: false, result_status: 'pending' }),
      ],
      offline(['a'])
    ).entries;
    expect(result.map(e => e.final_placement)).toEqual([1, null, null]);
  });

  it('ranks an Obedience Qualified with no time (untimed discipline)', () => {
    const result = applyLocalPlacements(
      [entry('a', { search_time_seconds: 0, trial: { trial_type: 'Obedience' } })],
      offline(['a'])
    ).entries;
    expect(result[0]?.final_placement).toBe(1);
  });
});
