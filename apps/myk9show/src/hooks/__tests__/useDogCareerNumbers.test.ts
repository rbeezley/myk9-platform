import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useDogCareerNumbers } from '../useDogCareerNumbers';

const reads = vi.hoisted(() => ({
  platform: undefined as unknown,
  manual: undefined as unknown,
  achievements: undefined as unknown,
  entries: undefined as unknown,
}));

vi.mock('@/hooks/queries/useExhibitorResults', () => ({
  useExhibitorResults: () => ({ data: reads.platform }),
}));
vi.mock('@/hooks/queries/useManualResultsDatabase', () => ({
  useQualifyingManualResultsQuery: () => ({ data: reads.manual }),
}));
vi.mock('@/hooks/queries/useAchievementsDatabase', () => ({
  useAchievements: () => ({ data: reads.achievements }),
}));
vi.mock('@/hooks/queries/useEntriesDatabase', () => ({
  useEntriesByDogQuery: () => ({ data: reads.entries }),
}));

const result = (id: string, resultStatus: string | null, dogId = 'dog-1') => ({
  id,
  dogId,
  resultStatus,
  resultsReleasedAt: '2026-01-02T00:00:00Z',
});
const numbers = () => renderHook(() => useDogCareerNumbers('dog-1')).result.current;

beforeEach(() => {
  reads.platform = [];
  reads.manual = [];
  reads.achievements = [];
  reads.entries = { rows: [], verified: true };
});

describe('useDogCareerNumbers', () => {
  it('counts every released and hand-added qualifying run, past the ten recent results', () => {
    reads.platform = [
      ...Array.from({ length: 12 }, (_, i) => result(`r${i}`, 'qualified')),
      result('nq', 'not_qualified'),
      result('other-dog', 'qualified', 'dog-2'),
    ];
    reads.manual = [{ result_status: 'qualified' }];

    expect(numbers().qualifyingRuns).toBe(13);
  });

  it('does not count a result that is still withheld', () => {
    reads.platform = [result('posted', 'qualified'), result('withheld', null)];

    expect(numbers().qualifyingRuns).toBe(1);
  });

  it('counts shows once, leaving out withdrawn, waitlisted and deleted entries', () => {
    reads.entries = {
      verified: true,
      rows: [
        { show_id: 'a', entry_status: 'accepted' },
        { show_id: 'a', entry_status: 'accepted' },
        { show: { id: 'b' }, entry_status: 'accepted' },
        { show_id: 'c', entry_status: 'withdrawn' },
        { show_id: 'd', entry_status: 'accepted', deleted_at: '2026-01-01' },
        { show_id: 'e', entry_status: 'waitlisted' },
        { show_id: 'f', entry_status: 'promotion-expired' },
        { show_id: 'g', entry_status: 'pending-payment' },
      ],
    };

    expect(numbers().showsEntered).toBe(2);
  });

  it('takes titles from the record, oldest first', () => {
    reads.achievements = [
      { id: '2', title: 'SCA', date_earned: '2026-02-01' },
      { id: '1', title: 'SCN', date_earned: '2025-02-01' },
    ];

    expect(numbers().titlesEarned).toBe(2);
    expect(numbers().recordedTitles.map(t => t.title)).toEqual(['SCN', 'SCA']);
  });

  it('reports unknown, not zero, until each read has answered', () => {
    reads.platform = undefined;
    reads.achievements = undefined;
    reads.entries = { rows: [], verified: false };

    expect(numbers()).toMatchObject({
      qualifyingRuns: null,
      titlesEarned: null,
      showsEntered: null,
    });
  });
});
