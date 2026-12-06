import { describe, expect, it } from 'vitest';
import type { UnsentScore } from '@/services/replication/unsentWork';
import { describeScoreFields, toUnsentScoreRow } from './unsentScoreDetails';

describe('describeScoreFields (MYK9-2068)', () => {
  it('lists the fifth area and the element time', () => {
    const { scoreRows } = describeScoreFields(
      {
        result_status: 'qualified',
        search_time_seconds: 150,
        area1_time_seconds: 10,
        area2_time_seconds: 20,
        area3_time_seconds: 30,
        area4_time_seconds: 40,
        area5_time_seconds: 50,
        element_time_seconds: 185.5,
      },
      false
    );
    expect(scoreRows.map(r => r.label)).toEqual(expect.arrayContaining(['Area 5', 'Element time']));
    expect(scoreRows.find(r => r.label === 'Element time')?.value).toBe('3:05.50');
  });
});

describe('Nationals-only score fields (MYK9-2813)', () => {
  /** What the regular scoresheet writes: the Nationals-only counts ride along as 0. */
  const CLUB_TRIAL_WRITE = {
    result_status: 'qualified',
    search_time_seconds: 45,
    total_correct_finds: 0,
    total_incorrect_finds: 0,
    total_faults: 0,
    no_finish_count: 0,
    points_earned: 0,
  };
  const NATIONALS_WRITE = {
    result_status: 'qualified',
    search_time_seconds: 45,
    total_correct_finds: 3,
    total_incorrect_finds: 1,
    total_faults: 2,
    no_finish_count: 1,
    points_earned: 85,
  };
  const scoreOf = (fields: Record<string, unknown>) =>
    ({
      entryId: 'e1',
      showId: 'show-1',
      entry: undefined,
      mutation: { rpc: { name: 'ringside', fields } },
      state: 'refused',
      retryIds: ['m1'],
      removeIds: ['m1'],
      hasOtherRefusedChange: false,
    }) as unknown as UnsentScore;

  it('shows a club trial only what a club trial records', () => {
    const { scoreRows } = describeScoreFields(CLUB_TRIAL_WRITE, false);
    expect(scoreRows).toEqual([
      { label: 'Result', value: expect.any(String) },
      { label: 'Time', value: '0:45.00' },
      { label: 'Faults', value: '0' },
    ]);
  });

  it('shows finds, finish-call errors and points at a Nationals show', () => {
    const { scoreRows } = describeScoreFields(NATIONALS_WRITE, true);
    expect(scoreRows.slice(2)).toEqual([
      { label: 'Correct finds', value: '3' },
      { label: 'Incorrect finds', value: '1' },
      { label: 'Faults', value: '2' },
      { label: 'Finish-call errors', value: '1' },
      { label: 'Points', value: '85' },
    ]);
  });

  it('keeps the removal question to the same fields', () => {
    const club = toUnsentScoreRow(scoreOf(CLUB_TRIAL_WRITE), 'Container Novice A', false);
    expect(club.scoreText).toMatch(/Time 0:45\.00 · Faults 0$/);
    expect(club.scoreText).not.toMatch(/finds|Finish-call|Points/);

    const nationals = toUnsentScoreRow(scoreOf(NATIONALS_WRITE), 'Container Novice A', true);
    expect(nationals.scoreText).toMatch(
      /Correct finds 3 · Incorrect finds 1 · Faults 2 · Finish-call errors 1 · Points 85$/
    );
  });
});
