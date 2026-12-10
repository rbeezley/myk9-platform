import { beforeEach, describe, expect, it, vi } from 'vitest';
import { features } from '@/config/features';
import {
  excludeIds,
  getPastShowsFilter,
  MAX_PAST_SHOW_IDS,
  resetPastShowsFilterCache,
} from '../pastShowsFilter';

const db = vi.hoisted(() => ({ showCount: 0, lookups: 0 }));

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    from: (table: string) => ({
      select: () => {
        const builder = {
          eq: () => builder,
          in: () => builder,
          limit: () => builder,
          then: (resolve: (value: unknown) => unknown) => {
            db.lookups += 1;
            const data =
              table === 'shows'
                ? Array.from({ length: db.showCount }, (_, i) => ({ id: `s${i}` }))
                : [{ id: 'tr1' }];
            return Promise.resolve({ data, error: null }).then(resolve);
          },
        };
        return builder;
      },
    }),
  },
}));
vi.mock('@myk9/core', () => ({ logger: { warn: vi.fn() } }));

describe('getPastShowsFilter', () => {
  beforeEach(() => {
    resetPastShowsFilterCache();
    features.replicationSkipPastShows = true;
    db.showCount = 2;
    db.lookups = 0;
  });

  it('is null when the flag is off or the pass is scoped, with no lookup', async () => {
    features.replicationSkipPastShows = false;
    await expect(getPastShowsFilter('')).resolves.toBeNull();
    features.replicationSkipPastShows = true;
    await expect(getPastShowsFilter('trial-1')).resolves.toBeNull();
    expect(db.lookups).toBe(0);
  });

  it('names the completed shows and their trials, and reuses the answer for a moment', async () => {
    const filter = await getPastShowsFilter('');
    expect([...filter!.showIds]).toEqual(['s0', 's1']);
    expect([...filter!.trialIds]).toEqual(['tr1']);
    const lookups = db.lookups;
    await getPastShowsFilter('');
    expect(db.lookups).toBe(lookups);
  });

  it('fails open past the URL-size cap', async () => {
    db.showCount = MAX_PAST_SHOW_IDS + 1;
    await expect(getPastShowsFilter('')).resolves.toBeNull();
  });
});

describe('excludeIds', () => {
  it('adds one NOT IN per chunk of 50 ids and nothing for an empty set', () => {
    const not = vi.fn().mockReturnThis();
    const query = { not };
    excludeIds(query, 'show_id', new Set(Array.from({ length: 120 }, (_, i) => `id${i}`)));
    expect(not).toHaveBeenCalledTimes(3);
    expect(not.mock.calls[0]![0]).toBe('show_id');
    excludeIds(query, 'show_id', new Set());
    expect(not).toHaveBeenCalledTimes(3);
  });
});
