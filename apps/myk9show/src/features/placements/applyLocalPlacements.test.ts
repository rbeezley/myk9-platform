import { describe, expect, it } from 'vitest';
import { applyLocalPlacements, type OverlayEntry } from './applyLocalPlacements';
import { EMPTY_STATE, type LocalPlacementState } from './localPlacementStore';
import type { QueuedCoinFlip } from './queuedCoinFlips';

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
  queuedFlips: [] as QueuedCoinFlip[],
});

describe('applyLocalPlacements (MYK9-3130)', () => {
  it('holds the ribbon of a scored dog that was pulled (MYK9-3790)', () => {
    const result = applyLocalPlacements(
      [entry('a', { time: 20, checkInStatus: 'pulled' }), entry('b', { time: 40 })],
      offline(['a'])
    );
    // The pulled dog owes no run, so the class is still complete on the dog that does.
    expect(placed(result, 'a')).toEqual([null, null]);
    expect(placed(result, 'b')).toEqual([2, null]);
  });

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

  it('marks an exact tie unresolved until its coin flip is recorded', () => {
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
});

describe('applyLocalPlacements with a coin flip waiting to be sent (MYK9-3163)', () => {
  const tied = [entry('a'), entry('b')];

  it('places the tie in the flipped order and keeps what it showed', () => {
    const result = applyLocalPlacements(tied, {
      ...offline([]),
      queuedFlips: [{ classId: 'class-1', order: ['b', 'a'] }],
    });
    expect(placed(result, 'b')).toEqual([1, null]);
    expect(placed(result, 'a')).toEqual([2, null]);
    expect(result.placements.get('b')?.tiebreak).toBe(1);
    expect(result.snapshots['class-1']?.entries.b?.placement).toBe(1);
  });

  it('a correction queued behind it wins', () => {
    const result = applyLocalPlacements(tied, {
      ...offline([]),
      queuedFlips: [
        { classId: 'class-1', order: ['b', 'a'] },
        { classId: 'class-1', order: ['a', 'b'] },
      ],
    });
    expect(placed(result, 'a')).toEqual([1, null]);
    expect(placed(result, 'b')).toEqual([2, null]);
  });

  it('shows it while it is still being sent, connection or not', () => {
    const result = applyLocalPlacements(tied, {
      ...offline([], EMPTY_STATE, false),
      queuedFlips: [{ classId: 'class-1', order: ['b', 'a'] }],
    });
    expect(placed(result, 'b')).toEqual([1, null]);
  });

  // Codex on PR 6309: the download after reconnecting must not become what the laptop "showed".
  it('keeps the offline snapshot once connected, whatever has downloaded since', () => {
    const queuedFlips: QueuedCoinFlip[] = [{ classId: 'class-1', order: ['b', 'a'] }];
    const first = applyLocalPlacements(tied, { ...offline([]), queuedFlips });
    const later = applyLocalPlacements([entry('a', { faults: 0 }), entry('b', { faults: 3 })], {
      ...offline([], { ...EMPTY_STATE, snapshots: first.snapshots }, false),
      queuedFlips,
    });
    expect(later.snapshots).toEqual({});
  });

  it('shows no placements and records nothing while the flip queue cannot be read', () => {
    const result = applyLocalPlacements(tied, { ...offline(['a']), queuedFlips: null });
    expect(placed(result, 'a')).toEqual([null, null]);
    expect(placed(result, 'b')).toEqual([null, null]);
    expect(result.snapshots).toEqual({});
  });

  // A synced class with no snapshot: only its recorded flip says a correction may be waiting.
  it('hides a class with a recorded flip while the queue cannot be read, and no other', () => {
    const result = applyLocalPlacements(
      [
        entry('a', { tiebreak: 1 }),
        entry('b', { tiebreak: 2 }),
        entry('c', { classId: 'class-2' }),
      ],
      { ...offline([], EMPTY_STATE, false), queuedFlips: null }
    );
    // Explicit blank records: an absent one would leave the old winner on screen.
    const hidden = { placement: null, tie: null, tiebreak: null };
    expect(result.placements.get('a')).toEqual(hidden);
    expect(result.placements.get('b')).toEqual(hidden);
    expect(result.placements.has('c')).toBe(false);
    expect(result.snapshots).toEqual({});
  });
});
