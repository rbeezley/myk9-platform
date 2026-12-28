/**
 * Tests for the shared run-queue primitive.
 *
 * These pin the ordering + exclusion rules that MYK9-77 (class-row next-up
 * preview), MYK9-79 (favorite-dog push proximity) and MYK9-83 (gate ranking)
 * all depend on. The in-ring dog is excluded from the
 * pending queue by user decision 2026-06-11 — do not "fix" that back.
 */

import { describe, expect, it } from 'vitest';
import {
  compareByRunOrder,
  findInRingEntry,
  formatPlaceInLine,
  formatRunQueueState,
  parseClaimState,
  resolveClaim,
  runQueueStateNote,
  notRunningLabel,
  notRunningReasonOf,
  isInQueue,
  isInRingEntry,
  nextPendingCandidates,
  pendingByRunOrder,
  placeInLine,
  placesInLine,
  runQueueStateOf,
  type RunQueueEntry,
} from './runQueue';

function entry(overrides: Partial<RunQueueEntry> & { id: string; armband: number }): RunQueueEntry {
  return { isScored: false, ...overrides };
}

describe('pendingByRunOrder', () => {
  it('excludes the in-ring dog from the waiting queue', () => {
    const entries = [
      entry({ id: 'e1', armband: 1, status: 'in-ring' }),
      entry({ id: 'e2', armband: 2 }),
      entry({ id: 'e3', armband: 3 }),
    ];
    expect(pendingByRunOrder(entries).map(e => e.id)).toEqual(['e2', 'e3']);
  });

  it('orders by exhibitorOrder with armband fallback', () => {
    const entries = [
      entry({ id: 'e1', armband: 9, exhibitorOrder: 1 }),
      entry({ id: 'e2', armband: 1, exhibitorOrder: 2 }),
      entry({ id: 'e3', armband: 5 }), // no exhibitorOrder → falls back to armband 5
    ];
    expect(pendingByRunOrder(entries).map(e => e.id)).toEqual(['e1', 'e2', 'e3']);
  });

  it('excludes scored and pulled entries', () => {
    const entries = [
      entry({ id: 'e1', armband: 1, isScored: true }),
      entry({ id: 'e2', armband: 2, status: 'pulled' }),
      entry({ id: 'e3', armband: 3 }),
    ];
    expect(pendingByRunOrder(entries).map(e => e.id)).toEqual(['e3']);
  });

  it('does not mutate the caller’s array', () => {
    const entries = [entry({ id: 'e1', armband: 3 }), entry({ id: 'e2', armband: 1 })];
    pendingByRunOrder(entries);
    expect(entries.map(e => e.id)).toEqual(['e1', 'e2']);
  });

  it('preserves the caller’s row type so extra display fields survive', () => {
    const rows = [
      { id: 'e1', armband: 1, isScored: false, breed: 'Golden Retriever', callName: 'Bella' },
    ];
    expect(pendingByRunOrder(rows)[0]?.breed).toBe('Golden Retriever');
  });
});

describe('nextPendingCandidates', () => {
  const entries = [
    entry({ id: 'e1', armband: 1, status: 'in-ring' }),
    entry({ id: 'e2', armband: 2 }),
    entry({ id: 'e3', armband: 3 }),
    entry({ id: 'e4', armband: 4 }),
    entry({ id: 'e5', armband: 5 }),
  ];

  it('returns the next N waiting dogs in run order', () => {
    expect(nextPendingCandidates(entries, 3).map(e => e.id)).toEqual(['e2', 'e3', 'e4']);
  });

  it('returns fewer when the class is nearly done', () => {
    const nearlyDone = [
      entry({ id: 'e1', armband: 1, isScored: true }),
      entry({ id: 'e2', armband: 2 }),
    ];
    expect(nextPendingCandidates(nearlyDone, 3).map(e => e.id)).toEqual(['e2']);
  });

  it('returns an empty array for a finished class or a non-positive limit', () => {
    expect(nextPendingCandidates([entry({ id: 'e1', armband: 1, isScored: true })], 3)).toEqual([]);
    expect(nextPendingCandidates(entries, 0)).toEqual([]);
    expect(nextPendingCandidates(entries, -1)).toEqual([]);
  });
});

describe('findInRingEntry', () => {
  it('finds the in-ring dog via status', () => {
    const entries = [
      entry({ id: 'e1', armband: 1 }),
      entry({ id: 'e2', armband: 2, status: 'in-ring' }),
    ];
    expect(findInRingEntry(entries)?.id).toBe('e2');
  });

  it('honors the deprecated inRing flag the data adapter still sets', () => {
    const entries = [entry({ id: 'e1', armband: 1, inRing: true })];
    expect(findInRingEntry(entries)?.id).toBe('e1');
    expect(isInRingEntry(entries[0]!)).toBe(true);
  });

  it('returns null when no dog is in the ring', () => {
    expect(findInRingEntry([entry({ id: 'e1', armband: 1 })])).toBeNull();
  });
});

describe('isInQueue / compareByRunOrder', () => {
  it('treats unscored, unpulled entries as still due to run', () => {
    expect(isInQueue(entry({ id: 'e1', armband: 1 }))).toBe(true);
    expect(isInQueue(entry({ id: 'e2', armband: 2, isScored: true }))).toBe(false);
    expect(isInQueue(entry({ id: 'e3', armband: 3, status: 'pulled' }))).toBe(false);
  });

  it('sorts by exhibitorOrder ahead of armband', () => {
    const a = entry({ id: 'a', armband: 50, exhibitorOrder: 1 });
    const b = entry({ id: 'b', armband: 2 });
    expect(compareByRunOrder(a, b)).toBeLessThan(0);
  });
});

// MYK9-995: run order is not unique per class, so equal keys must break the
// same way on every device and on the server (get_my_entry_queue_places).
describe('compareByRunOrder ties', () => {
  it('breaks a run-order tie by armband, whatever order the rows arrive in', () => {
    const nine = entry({ id: 'x-nine', armband: 9, exhibitorOrder: 4 });
    const three = entry({ id: 'x-three', armband: 3, exhibitorOrder: 4 });
    expect(pendingByRunOrder([nine, three]).map(e => e.id)).toEqual(['x-three', 'x-nine']);
    expect(pendingByRunOrder([three, nine]).map(e => e.id)).toEqual(['x-three', 'x-nine']);
  });

  it('breaks a tie on run order AND armband by id', () => {
    const b = entry({ id: 'b', armband: 7, exhibitorOrder: 2 });
    const a = entry({ id: 'a', armband: 7, exhibitorOrder: 2 });
    expect(pendingByRunOrder([b, a]).map(e => e.id)).toEqual(['a', 'b']);
  });

  it('breaks an armband-fallback tie (one ordered, one not) by armband', () => {
    // Run order 5 and an unordered dog wearing armband 5 share key 5.
    const ordered = entry({ id: 'o', armband: 40, exhibitorOrder: 5 });
    const unordered = entry({ id: 'u', armband: 5 });
    expect(pendingByRunOrder([ordered, unordered]).map(e => e.id)).toEqual(['u', 'o']);
  });

  it('leaves untied ordering exactly as before', () => {
    const rows = [
      entry({ id: 'z', armband: 1, exhibitorOrder: 30 }),
      entry({ id: 'y', armband: 99, exhibitorOrder: 10 }),
      entry({ id: 'x', armband: 20 }),
    ];
    expect(pendingByRunOrder(rows).map(e => e.id)).toEqual(['y', 'x', 'z']);
  });
});

describe('place in line (MYK9-992)', () => {
  // Realistic post-reorder class: stored numbers start above 1 and have gaps.
  const klass = [
    entry({ id: 'done', armband: 1, exhibitorOrder: 2, isScored: true }),
    entry({ id: 'ring', armband: 2, exhibitorOrder: 7, status: 'in-ring' }),
    entry({ id: 'a', armband: 3, exhibitorOrder: 31 }),
    entry({ id: 'b', armband: 4, exhibitorOrder: 9 }),
    entry({ id: 'pulled', armband: 5, exhibitorOrder: 8, status: 'pulled' }),
    entry({ id: 'c', armband: 6, exhibitorOrder: 12 }),
  ];

  it('numbers waiting dogs 1..N regardless of the stored numbers', () => {
    expect(['b', 'c', 'a'].map(id => placeInLine(klass, id))).toEqual([1, 2, 3]);
  });

  it('reports no place for in-ring, finished, pulled and unknown dogs', () => {
    expect(['ring', 'done', 'pulled', 'nope'].map(id => placeInLine(klass, id))).toEqual([
      null,
      null,
      null,
      null,
    ]);
  });

  it('reports the state of dogs that have no place', () => {
    expect(runQueueStateOf(klass, 'ring')).toEqual({ kind: 'in-ring' });
    expect(runQueueStateOf(klass, 'done')).toEqual({ kind: 'done' });
    expect(runQueueStateOf(klass, 'pulled')).toEqual({ kind: 'pulled' });
    expect(runQueueStateOf(klass, 'nope')).toBeNull();
  });

  it('reads a completed status as done even when no score was recorded', () => {
    const rows = [entry({ id: 'x', armband: 1, status: 'completed', isScored: false })];
    expect(runQueueStateOf(rows, 'x')).toEqual({ kind: 'done' });
  });

  it('keeps a pulled dog pulled even when it was already scored', () => {
    const rows = [entry({ id: 'x', armband: 1, isScored: true, status: 'pulled' })];
    expect(runQueueStateOf(rows, 'x')).toEqual({ kind: 'pulled' });
  });

  it('honours the deprecated inRing flag like the queue does', () => {
    const rows = [entry({ id: 'x', armband: 1, inRing: true }), entry({ id: 'y', armband: 2 })];
    expect(runQueueStateOf(rows, 'x')).toEqual({ kind: 'in-ring' });
    expect(placeInLine(rows, 'y')).toBe(1);
  });

  it('formats places and states', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(formatPlaceInLine)).toEqual([
      'Next up',
      '2nd up',
      '3rd up',
      '4th up',
      '11th up',
      '12th up',
      '13th up',
      '21st up',
      '22nd up',
      '23rd up',
      '101st up',
      '111th up',
    ]);
    expect(formatRunQueueState({ kind: 'waiting', place: 2 })).toBe('2nd up');
    expect(formatRunQueueState({ kind: 'waiting-unknown' })).toBe('Waiting');
    expect(formatRunQueueState({ kind: 'in-ring' })).toBe('In the ring');
    expect(formatRunQueueState({ kind: 'done' })).toBe('Done');
    expect(formatRunQueueState({ kind: 'pulled' })).toBe('Pulled');
  });

  it('words a paper class and a stale order once (MYK9-1970)', () => {
    expect(formatRunQueueState({ kind: 'paper', place: 7 })).toBe('7th in the running order');
    expect(formatRunQueueState({ kind: 'paper' })).toBe('In the running order');
    expect(formatRunQueueState({ kind: 'stale' })).toBe('Order may be out of date');
    expect(runQueueStateNote({ kind: 'paper', place: 7 })).toBe(
      'This class is scored on paper. Listen for your number at the ring.'
    );
    expect(runQueueStateNote({ kind: 'stale' })).toBeNull();
    expect(runQueueStateNote({ kind: 'waiting', place: 2 })).toBeNull();
  });

  it('resolves a claim: the server answer, else paper from the class or the show, else unknown (MYK9-1970)', () => {
    // An explicit server claim always wins.
    expect(resolveClaim({ server: 'live', classOnPaper: true })).toBe('live');
    expect(resolveClaim({ server: 'stale' })).toBe('stale');
    // No claim: the class flag, else the show switch when the class follows the show.
    expect(resolveClaim({ classOnPaper: true })).toBe('paper');
    expect(resolveClaim({ classOnPaper: null, showUsesDeviceScoring: false })).toBe('paper');
    expect(resolveClaim({ showUsesDeviceScoring: false })).toBe('paper');
    // A class explicitly on devices is not paper whatever the show says.
    expect(resolveClaim({ classOnPaper: false, showUsesDeviceScoring: false })).toBe('stale');
    // Nothing known: never live, unless the caller says what an unknown means.
    expect(resolveClaim({})).toBe('stale');
    expect(resolveClaim({ classOnPaper: null, showUsesDeviceScoring: true })).toBe('stale');
    expect(resolveClaim({ unknown: 'live' })).toBe('live');
    expect(resolveClaim({ showUsesDeviceScoring: false, unknown: 'live' })).toBe('paper');
  });

  it('reads only the three claim states the server sends', () => {
    expect(parseClaimState('paper')).toBe('paper');
    expect(parseClaimState('stale')).toBe('stale');
    expect(parseClaimState('live')).toBe('live');
    expect(parseClaimState(null)).toBeNull();
    expect(parseClaimState('PAPER')).toBeNull();
  });
});

describe('check-in completed without a score (MYK9-996)', () => {
  const rows = [
    entry({ id: 'ran', armband: 1, exhibitorOrder: 2, status: 'completed', isScored: false }),
    entry({ id: 'a', armband: 2, exhibitorOrder: 9 }),
    entry({ id: 'b', armband: 3, exhibitorOrder: 31 }),
  ];

  it('is out of the queue, so later dogs are not pushed back a place', () => {
    expect(isInQueue(rows[0])).toBe(false);
    expect(pendingByRunOrder(rows).map(e => e.id)).toEqual(['a', 'b']);
    expect(nextPendingCandidates(rows, 1).map(e => e.id)).toEqual(['a']);
    expect(['a', 'b'].map(id => placeInLine(rows, id))).toEqual([1, 2]);
  });

  it('agrees with the state helper: the same dog is done', () => {
    expect(runQueueStateOf(rows, 'ran')).toEqual({ kind: 'done' });
  });
});

describe('withdrawn state', () => {
  it('is its own state and label, never Pulled', () => {
    const rows = [entry({ id: 'w', armband: 1, status: 'withdrawn' })];
    expect(runQueueStateOf(rows, 'w')).toEqual({ kind: 'withdrawn' });
    expect(formatRunQueueState({ kind: 'withdrawn' })).toBe('Withdrawn');
    expect(formatRunQueueState({ kind: 'pulled' })).toBe('Pulled');
  });
});

describe('queue membership is an allowlist (MYK9-992 / MYK9-996)', () => {
  // Every status either adapter can hand the queue. A new status must be added
  // here AND to the allowlist or denied on purpose; an unlisted one is out.
  const STATUS_TABLE: Array<[string | undefined, boolean]> = [
    // [status, still to run (isInQueue)]
    [undefined, true],
    ['no-status', true],
    ['checked-in', true],
    ['at-gate', true],
    ['come-to-gate', true],
    ['conflict', true],
    ['in-ring', true], // in the queue's rows; pendingByRunOrder drops it separately
    ['competing', true], // legacy in-ring synonym, unchanged
    ['draft', true],
    ['submitted', true],
    ['paid', true],
    ['confirmed', true],
    ['scheduled', true],
    ['pending-payment', true],
    ['promotion-expired', true],
    ['move-up-requested', true],
    ['pulled', false],
    ['completed', false],
    ['withdrawn', false],
    ['scratched', false],
    ['absent', false],
    ['moved', false],
    ['not_accepted', false],
    ['some-future-status', false],
  ];

  it.each(STATUS_TABLE)('status %s -> in queue: %s', (status, expected) => {
    expect(isInQueue(entry({ id: 'x', armband: 1, status }))).toBe(expected);
  });

  it('numbers only the waiting dogs 1..N in a mixed class', () => {
    const rows = [
      entry({ id: 'wd', armband: 1, exhibitorOrder: 2, status: 'withdrawn' }),
      entry({ id: 'pu', armband: 2, exhibitorOrder: 3, status: 'pulled' }),
      entry({ id: 'co', armband: 3, exhibitorOrder: 4, status: 'completed' }),
      entry({ id: 'ri', armband: 4, exhibitorOrder: 5, status: 'in-ring' }),
      entry({ id: 'sc', armband: 5, exhibitorOrder: 6, isScored: true }),
      entry({ id: 'w1', armband: 6, exhibitorOrder: 9 }),
      entry({ id: 'w2', armband: 7, exhibitorOrder: 31 }),
    ];
    expect(pendingByRunOrder(rows).map(e => e.id)).toEqual(['w1', 'w2']);
    expect(['w1', 'w2'].map(id => placeInLine(rows, id))).toEqual([1, 2]);
    expect(['wd', 'pu', 'co', 'ri', 'sc'].map(id => runQueueStateOf(rows, id)?.kind)).toEqual([
      'withdrawn',
      'pulled',
      'done',
      'in-ring',
      'done',
    ]);
  });

  it('puts a lone waiting dog first behind a withdrawn one', () => {
    const rows = [
      entry({ id: 'wd', armband: 1, exhibitorOrder: 2, status: 'withdrawn' }),
      entry({ id: 'w', armband: 2, exhibitorOrder: 3 }),
    ];
    expect(placeInLine(rows, 'w')).toBe(1);
  });
});

describe('a dog that is not running reads its own word (MYK9-1940)', () => {
  const rows = [
    entry({ id: 'm', armband: 1, status: 'moved' }),
    entry({ id: 'a', armband: 2, status: 'absent' }),
    entry({ id: 'p', armband: 3, status: 'pulled' }),
    entry({ id: 's', armband: 4, status: 'scratched' }),
    entry({ id: 'w', armband: 5, status: 'withdrawn' }),
  ];
  const word = (id: string) => {
    const state = runQueueStateOf(rows, id);
    return state ? formatRunQueueState(state) : null;
  };

  it('moved, absent and pulled each read their own word', () => {
    expect(word('m')).toBe('Moved');
    expect(word('a')).toBe('Absent');
    expect(word('p')).toBe('Pulled');
  });

  it('keeps scratched as Pulled and withdrawn as Withdrawn', () => {
    expect(word('s')).toBe('Pulled');
    expect(word('w')).toBe('Withdrawn');
  });

  it('notRunningLabel gives the same words for the judge list', () => {
    expect(
      ['moved', 'absent', 'pulled', 'withdrawn'].map(r => notRunningLabel(r as never))
    ).toEqual(['Moved', 'Absent', 'Pulled', 'Withdrawn']);
  });

  it('a moved dog names the class it went to when the screen knows it', () => {
    expect(formatRunQueueState({ kind: 'moved', toClass: 'Novice A' })).toBe('Moved to Novice A');
    expect(notRunningLabel('moved', 'Novice A')).toBe('Moved to Novice A');
    expect(notRunningLabel('moved', undefined)).toBe('Moved');
    expect(notRunningLabel('absent', 'Novice A')).toBe('Absent');
  });
});

describe('notRunningReasonOf precedence (MYK9-1940)', () => {
  it.each([
    ['moved', 'pulled', 'moved'],
    ['absent', 'pulled', 'absent'],
    ['withdrawn', 'pulled', 'withdrawn'],
    ['scratched', 'checked-in', 'pulled'],
    ['confirmed', 'pulled', 'pulled'],
    ['confirmed', 'at-gate', undefined],
  ])('lifecycle %s with check-in %s reads %s', (lifecycle, checkIn, reason) => {
    expect(notRunningReasonOf(lifecycle, checkIn)).toBe(reason);
  });
});

describe('awaitingApproval (MYK9-2391)', () => {
  const dog = (id: string, armband: number, extra: Partial<RunQueueEntry> = {}): RunQueueEntry => ({
    id,
    armband,
    exhibitorOrder: armband,
    status: 'no-status',
    ...extra,
  });

  it('leaves a Pending dog out of the line, the ring and the place count, keeping the others in order', () => {
    const rows = [dog('p', 1, { awaitingApproval: true }), dog('a', 2), dog('b', 3)];
    expect(isInQueue(rows[0]!)).toBe(false);
    expect(pendingByRunOrder(rows).map(r => r.id)).toEqual(['a', 'b']);
    expect(placeInLine(rows, 'b')).toBe(2);
    expect(runQueueStateOf(rows, 'p')).toBeNull();
  });

  it('never names a Pending dog as in the ring, whatever its flags say', () => {
    const row = dog('p', 1, { awaitingApproval: true, inRing: true, status: 'in-ring' });
    expect(isInRingEntry(row)).toBe(false);
    expect(findInRingEntry([row])).toBeNull();
  });
});

describe('placesInLine (MYK9-3678)', () => {
  it('gives every row the same place placeInLine gives it, in any input order', () => {
    const statuses = [
      undefined,
      'no-status',
      'checked-in',
      'in-ring',
      'completed',
      'pulled',
      'scratched',
      'withdrawn',
      'absent',
      'moved',
      'declined',
    ];
    const rows = statuses.flatMap((status, index) =>
      [false, true].flatMap(isScored =>
        [undefined, false, true].map((inLine, variant) => ({
          id: `${index}-${isScored}-${variant}`,
          armband: ((index * 7 + variant) % 13) + 100,
          status,
          isScored,
          inLine,
          inRing: variant === 2 && index % 3 === 0,
          awaitingApproval: index === 2 && variant === 1,
        }))
      )
    );
    const places = placesInLine(rows);
    expect(places.size).toBeGreaterThan(0);
    for (const row of rows) {
      expect(places.get(row.id) ?? null, row.id).toBe(placeInLine(rows, row.id));
    }
  });
});
