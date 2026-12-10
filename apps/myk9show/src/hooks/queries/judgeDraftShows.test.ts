import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { JudgeClass } from '@/pages/judgeStatsUtils';

const getShowById = vi.hoisted(() => vi.fn());
vi.mock('@/services/replication', () => ({ replicatedShowsTable: { getShowById } }));

const inShows = vi.hoisted(() => vi.fn());
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: { from: () => ({ select: () => ({ in: inShows }) }) },
}));

import { withoutDraftShows, withoutLiveDraftShows } from './judgeDraftShows';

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

describe('withoutLiveDraftShows', () => {
  it('uses the live status, and keeps everything when it cannot be read', async () => {
    const all = [cls('a', 'draft'), cls('b', 'live')];
    getShowById.mockResolvedValue({ status: 'draft' });
    inShows.mockResolvedValueOnce({
      data: [
        { id: 'draft', status: 'draft' },
        { id: 'live', status: 'published' },
      ],
      error: null,
    });
    expect((await withoutLiveDraftShows(all)).map(c => c.id)).toEqual(['b']);

    // A cached draft is ignored when the server says published.
    inShows.mockResolvedValueOnce({ data: [{ id: 'draft', status: 'published' }], error: null });
    expect((await withoutLiveDraftShows(all)).map(c => c.id)).toEqual(['a', 'b']);

    inShows.mockResolvedValueOnce({ data: null, error: new Error('offline') });
    expect(await withoutLiveDraftShows(all)).toEqual(all);
  });
});
