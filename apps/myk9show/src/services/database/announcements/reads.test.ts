import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getAnnouncementsByShows } from './reads';

const db = vi.hoisted(() => ({
  pages: [] as Array<{ data: unknown[]; error: unknown; count: number }>,
  reads: [] as { announcement_id: string }[],
  readsError: null as Error | null,
  from: vi.fn(),
  inFilter: vi.fn(),
}));

vi.mock('../supabaseClient', () => ({
  supabase: {
    from: (table: string) => {
      db.from(table);
      const query: Record<string, unknown> = {};
      for (const method of ['select', 'eq', 'or', 'order']) query[method] = () => query;
      query.in = (column: string, values: string[]) => {
        db.inFilter(column, values);
        return table === 'show_announcement_reads'
          ? Promise.resolve({ data: db.reads, error: db.readsError })
          : query;
      };
      query.range = () => Promise.resolve(db.pages.shift());
      return query;
    },
  },
}));

const row = (id: string, showId: string) => ({ id, show_id: showId });

beforeEach(() => {
  vi.clearAllMocks();
  db.pages = [];
  db.reads = [];
  db.readsError = null;
});

describe('getAnnouncementsByShows', () => {
  it('reads four shows with one row request and one read-state request', async () => {
    const shows = ['s1', 's2', 's3', 's4'];
    db.pages = [{ data: shows.map(s => row(`a-${s}`, s)), error: null, count: 4 }];
    db.reads = [{ announcement_id: 'a-s2' }];

    const result = await getAnnouncementsByShows(shows);

    expect(db.from.mock.calls).toEqual([['show_announcements'], ['show_announcement_reads']]);
    expect(db.inFilter).toHaveBeenCalledWith('show_id', shows);
    expect(result.map(a => a.is_read)).toEqual([false, true, false, false]);
  });

  it('keeps paging while the server returns fewer rows than it counted', async () => {
    db.pages = [
      { data: [row('a', 's1')], error: null, count: 2 },
      { data: [row('b', 's1')], error: null, count: 2 },
    ];

    expect((await getAnnouncementsByShows(['s1'])).map(a => a.id)).toEqual(['a', 'b']);
  });

  it('returns nothing and asks for no receipts when the shows have no announcements', async () => {
    db.pages = [{ data: [], error: null, count: 0 }];

    await expect(getAnnouncementsByShows(['s1'])).resolves.toEqual([]);
    expect(db.from.mock.calls).toEqual([['show_announcements']]);
  });

  it('fails when the read receipts cannot be read', async () => {
    db.pages = [{ data: [row('a', 's1')], error: null, count: 1 }];
    db.readsError = new Error('receipts');

    await expect(getAnnouncementsByShows(['s1'])).rejects.toThrow('receipts');
  });

  it('fails the whole read when a page fails', async () => {
    db.pages = [{ data: [], error: new Error('nope'), count: 0 }];

    await expect(getAnnouncementsByShows(['s1'])).rejects.toThrow('nope');
  });
});
