import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { JudgeClass } from '@/pages/judgeStatsUtils';

const getShowById = vi.hoisted(() => vi.fn());
vi.mock('@/services/replication', () => ({ replicatedShowsTable: { getShowById } }));

import { withoutDraftShows } from './judgeDraftShows';

const cls = (id: string, showId: string) => ({ id, showId }) as unknown as JudgeClass;

describe('withoutDraftShows', () => {
  beforeEach(() => {
    getShowById.mockReset();
  });

  it('drops classes of a draft show and keeps published and unknown shows', async () => {
    getShowById.mockImplementation(async (id: string) => {
      if (id === 'draft') return { status: 'draft' };
      if (id === 'live') return { status: 'published' };
      if (id === 'throws') throw new Error('store unreadable');
      return null;
    });

    const result = await withoutDraftShows([
      cls('a', 'draft'),
      cls('b', 'live'),
      cls('c', 'unknown'),
      cls('d', 'throws'),
    ]);

    expect(result.map(c => c.id)).toEqual(['b', 'c', 'd']);
  });
});
