import { describe, expect, it } from 'vitest';
import { mergeCanonicalEntry, normalizeCanonicalEntry } from './useShowEntriesForUser';

describe('normalizeCanonicalEntry', () => {
  it('maps released scored fields into competition data', () => {
    const entry = normalizeCanonicalEntry({
      id: 'entry-1',
      show_id: 'show-1',
      class_id: 'class-1',
      dog_id: 'dog-1',
      entry_status: 'confirmed',
      is_scored: true,
      result_status: 'qualified',
      search_time_seconds: 38.5,
      final_placement: 1,
      total_faults: 0,
      scoring_completed_at: '2026-08-01T09:15:00Z',
      updated_at: '2026-08-01T09:15:00Z',
    });

    expect(entry?.competitionData).toMatchObject({
      qualified: true,
      time: '0:38.50',
      placement: '1',
      faults: 0,
    });
  });

  it('keeps scored rows without released result fields pending', () => {
    const entry = normalizeCanonicalEntry({
      id: 'entry-1',
      show_id: 'show-1',
      class_id: 'class-1',
      dog_id: 'dog-1',
      entry_status: 'confirmed',
      is_scored: true,
      result_status: null,
      updated_at: '2026-08-01T09:15:00Z',
    });

    expect(entry?.competitionData).toBeUndefined();
  });

  // MYK9-2772: the run queue reads these as Ringside's replicated queue does.
  it('reads the held flag from a canonical row', () => {
    const entry = normalizeCanonicalEntry({
      id: 'e1',
      show_id: 's1',
      class_id: 'c1',
      dog_id: 'd1',
      entry_status: 'confirmed',
      result_status: 'absent',
      awaiting_registration_number: true,
    });
    expect(entry?.awaitingRegistrationNumber).toBe(true);
  });

  // MYK9-2786: the server's finished flag, readable while the result is withheld.
  it('reads the finished flag, and the canonical read clears a stale one', () => {
    const base = {
      id: 'e1',
      show_id: 's1',
      class_id: 'c1',
      dog_id: 'd1',
      entry_status: 'confirmed',
      result_status: null,
    };
    const finished = normalizeCanonicalEntry({ ...base, is_finished: true });
    expect(finished?.isFinished).toBe(true);
    const cleared = normalizeCanonicalEntry({ ...base, is_finished: false });
    expect(cleared?.isFinished).toBeUndefined();
    if (!cleared || !finished) throw new Error('both rows normalize');
    expect(mergeCanonicalEntry(cleared, finished).isFinished).toBeUndefined();
    // Released: the visible result keeps it finished; a reset to pending clears a stale flag.
    expect(normalizeCanonicalEntry({ ...base, result_status: 'absent' })?.isFinished).toBe(true);
    expect(
      normalizeCanonicalEntry({ ...base, result_status: 'pending', is_finished: true })?.isFinished
    ).toBeUndefined();
  });
});
