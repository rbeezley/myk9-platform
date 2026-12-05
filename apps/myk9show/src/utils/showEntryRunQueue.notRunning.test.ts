/**
 * MYK9-1940: the exhibitor's rows and the judge's list share one precedence. A lifecycle status
 * (moved, absent, withdrawn) beats a check-in `pulled`, the later and more definite fact.
 */
import { describe, expect, it } from 'vitest';
import { formatRunQueueState } from '@myk9/ringside/run-queue';
import type { ShowEntry } from '@/store/entry-store-types';
import { dogsAheadInClass, ownEntryQueueState } from './showEntryRunQueue';

const wordFor = (status: string, checkInStatus: string) => {
  const entry = { id: 'e1', status, checkInStatus } as unknown as ShowEntry;
  const state = ownEntryQueueState(entry);
  return state ? formatRunQueueState(state) : null;
};

describe('ownEntryQueueState precedence', () => {
  it.each([
    ['moved', 'pulled', 'Moved'],
    ['absent', 'pulled', 'Absent'],
    ['withdrawn', 'pulled', 'Withdrawn'],
    ['moved', 'in-ring', 'Moved'],
    ['scratched', 'checked-in', 'Pulled'],
    ['confirmed', 'pulled', 'Pulled'],
  ])('lifecycle %s with check-in %s reads %s', (status, checkIn, word) => {
    expect(wordFor(status, checkIn)).toBe(word);
  });
});

// MYK9-2391: an entry awaiting approval has no place in line, for itself or for the dogs behind it.
describe('a Pending entry in the class queue', () => {
  const entry = (id: string, status: string, runOrder: number) =>
    ({
      id,
      status,
      checkInStatus: 'no-status',
      registrationData: { armband: String(runOrder), runOrder },
    }) as unknown as ShowEntry;

  it.each(['submitted', 'pending', 'draft', 'paid', 'promotion-expired'])(
    'is not counted ahead of a confirmed dog and names no state of its own (%s)',
    status => {
      const entries = [
        entry('p', status, 1),
        entry('a', 'confirmed', 2),
        entry('me', 'confirmed', 3),
      ];
      expect(dogsAheadInClass(entries, 'me')).toBe(1);
      expect(dogsAheadInClass(entries, 'p')).toBeNull();
      expect(ownEntryQueueState(entries[0]!)).toBeNull();
    }
  );
});

// MYK9-2772: the exhibitor's rows leave out the dogs Ringside's replicated queue leaves out.
describe('a dog with no place in line on Ringside', () => {
  const entry = (id: string, runOrder: number, extra: Partial<ShowEntry> = {}) =>
    ({
      id,
      status: 'confirmed',
      checkInStatus: 'no-status',
      registrationData: { armband: String(runOrder), runOrder },
      ...extra,
    }) as unknown as ShowEntry;

  it.each([
    ['held for its registration number', { awaitingRegistrationNumber: true as const }],
    ['deleted', { deletedAt: '2026-12-01T00:00:00Z' }],
    ['absent by result, unscored', { resultStatus: 'absent' }],
    ['excused by result, unscored', { resultStatus: 'excused' }],
  ])('is %s: not counted ahead and never "Waiting"', (_label, extra) => {
    const entries = [entry('x', 1, extra), entry('a', 2), entry('me', 3)];
    expect(dogsAheadInClass(entries, 'me')).toBe(1);
    expect(dogsAheadInClass(entries, 'x')).toBeNull();
    const state = ownEntryQueueState(entries[0]!);
    expect(state?.kind).not.toBe('waiting-unknown');
  });

  it('reads an unscored absent result as Absent', () => {
    const state = ownEntryQueueState(entry('x', 1, { resultStatus: 'absent' }));
    expect(state ? formatRunQueueState(state) : null).toBe('Absent');
  });
});
