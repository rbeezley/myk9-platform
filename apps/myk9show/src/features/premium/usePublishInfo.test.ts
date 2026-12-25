import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockUseQuery = vi.fn();

vi.mock('@tanstack/react-query', () => ({
  useQuery: (options: unknown) => {
    mockUseQuery(options);
    return { data: undefined };
  },
}));

const maybeSingleMock = vi.hoisted(() => vi.fn());
const getPublicUrlMock = vi.hoisted(() => vi.fn());
const invokeMock = vi.hoisted(() => vi.fn());
const selectMock = vi.hoisted(() =>
  vi.fn((_columns: string) => ({
    eq: vi.fn(() => ({ maybeSingle: maybeSingleMock })),
  }))
);

const officialsResultMock = vi.hoisted(() => vi.fn());
const officialsFromMock = vi.hoisted(() => vi.fn());

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    functions: { invoke: invokeMock },
    from: vi.fn((table: string) => {
      if (table === 'show_officials') {
        officialsFromMock(table);
        const chain = {
          select: vi.fn(() => chain),
          eq: vi.fn(() => chain),
          order: vi.fn(() => chain),
          limit: vi.fn(() => officialsResultMock()),
        };
        return chain;
      }
      return { select: selectMock };
    }),
    storage: { from: vi.fn(() => ({ getPublicUrl: getPublicUrlMock })) },
  },
}));

const fetchPremiumFactsMock = vi.hoisted(() => vi.fn());
vi.mock('./fetchPremium', () => ({ fetchPremiumFacts: fetchPremiumFactsMock }));

import { generatedPremium } from './__tests__/fixtures/generatedPremium';
import { premiumFactsFingerprint } from './premiumFactsFingerprint';
import { classifyPremiumPublishState } from '@/features/show-workbench/premiumPublishState';
import { fetchPublishInfo, usePublishInfo } from './usePublishInfo';

describe('usePublishInfo', () => {
  beforeEach(() => {
    mockUseQuery.mockClear();
    maybeSingleMock.mockReset();
    selectMock.mockClear();
    getPublicUrlMock.mockReset();
    officialsResultMock.mockReset();
    officialsResultMock.mockResolvedValue({ data: [], error: null });
    officialsFromMock.mockClear();
    invokeMock.mockReset();
    fetchPremiumFactsMock.mockReset();
    invokeMock.mockResolvedValue({ data: { url: 'https://signed.test/current.pdf' }, error: null });
  });

  it('returns durable publication metadata without requiring a signed URL', async () => {
    maybeSingleMock.mockResolvedValue({
      data: {
        published_premium_path: 'show-b/artifact-1.pdf',
        published_premium_url: 'https://attacker.example/forged.pdf',
        published_premium_at: '2026-05-09T12:00:00.000Z',
        updated_at: '2026-05-09T12:00:00.000Z',
        experience_is_published: true,
      },
      error: null,
    });
    await expect(fetchPublishInfo('show-b')).resolves.toMatchObject({
      publishedPath: 'show-b/artifact-1.pdf',
      publishedLocator: 'https://attacker.example/forged.pdf',
      hasPublishedPremium: true,
      versionedSchemaAvailable: true,
    });
    expect(invokeMock).not.toHaveBeenCalled();
    expect(getPublicUrlMock).not.toHaveBeenCalled();
  });

  describe('MYK9-2471 officials changes', () => {
    const publishedRow = {
      published_premium_path: 'show-b/artifact-1.pdf',
      published_premium_url: null,
      published_premium_at: '2026-11-26T12:00:00.000Z',
      updated_at: '2026-11-26T11:00:00.000Z',
      experience_is_published: true,
    };

    it('reports the newer official row as updatedAt so the published premium reads stale', async () => {
      maybeSingleMock.mockResolvedValue({ data: publishedRow, error: null });
      officialsResultMock.mockResolvedValue({
        data: [{ created_at: '2026-11-26T12:30:00.000Z' }],
        error: null,
      });
      const info = await fetchPublishInfo('show-b');
      expect(info.updatedAt).toBe('2026-11-26T12:30:00.000Z');
      expect(
        classifyPremiumPublishState({
          publishedPremiumUrl: info.publishedPath,
          publishedPremiumAt: info.publishedAt,
          updatedAt: info.updatedAt,
        })
      ).toBe('published-stale');
      expect(officialsFromMock).toHaveBeenCalledWith('show_officials');
    });

    it('keeps the show row time when officials are older or absent', async () => {
      maybeSingleMock.mockResolvedValue({ data: publishedRow, error: null });
      officialsResultMock.mockResolvedValue({
        data: [{ created_at: '2026-11-25T12:30:00.000Z' }],
        error: null,
      });
      await expect(fetchPublishInfo('show-b')).resolves.toMatchObject({
        updatedAt: '2026-11-26T11:00:00.000Z',
      });
      officialsResultMock.mockResolvedValue({ data: [], error: null });
      await expect(fetchPublishInfo('show-b')).resolves.toMatchObject({
        updatedAt: '2026-11-26T11:00:00.000Z',
      });
    });

    it('fails closed when the officials read fails', async () => {
      maybeSingleMock.mockResolvedValue({ data: publishedRow, error: null });
      officialsResultMock.mockResolvedValue({ data: null, error: new Error('rls') });
      await expect(fetchPublishInfo('show-b')).rejects.toThrow('rls');
    });
  });

  describe('MYK9-2645 fingerprint', () => {
    // The show was published at 02:46:45; publishing the show (status only) bumped updated_at to
    // 02:48:00, and an official was assigned earlier than that.
    const row = (fingerprint: string | null) => ({
      published_premium_path: 'show-b/artifact-1.pdf',
      published_premium_url: null,
      published_premium_at: '2026-11-30T02:46:45.000Z',
      updated_at: '2026-11-30T02:48:00.000Z',
      experience_is_published: true,
      published_premium_fingerprint: fingerprint,
    });
    const stateOf = (info: Awaited<ReturnType<typeof fetchPublishInfo>>) =>
      classifyPremiumPublishState({
        publishedPremiumUrl: info.publishedPath,
        publishedPremiumAt: info.publishedAt,
        updatedAt: info.updatedAt,
        factsChanged: info.factsChanged,
      });

    it('stays current when only the show row was written after the publish', async () => {
      const stored = await premiumFactsFingerprint(generatedPremium());
      maybeSingleMock.mockResolvedValue({ data: row(stored), error: null });
      fetchPremiumFactsMock.mockResolvedValue(generatedPremium());

      const info = await fetchPublishInfo('show-b');

      expect(info.factsChanged).toBe(false);
      expect(stateOf(info)).toBe('published-current');
    });

    it('goes stale when a printed fact changed after the publish', async () => {
      const stored = await premiumFactsFingerprint(generatedPremium());
      const changed = generatedPremium();
      changed.show.preEntryFee = 40;
      maybeSingleMock.mockResolvedValue({ data: row(stored), error: null });
      fetchPremiumFactsMock.mockResolvedValue(changed);

      const info = await fetchPublishInfo('show-b');

      expect(info.factsChanged).toBe(true);
      expect(stateOf(info)).toBe('published-stale');
    });

    it('keeps the timestamp rule when no fingerprint was stored', async () => {
      maybeSingleMock.mockResolvedValue({ data: row(null), error: null });

      const info = await fetchPublishInfo('show-b');

      expect(fetchPremiumFactsMock).not.toHaveBeenCalled();
      expect(info.factsChanged).toBeNull();
      expect(info.updatedAt).toBe('2026-11-30T02:48:00.000Z');
      expect(stateOf(info)).toBe('published-stale');
    });

    it('keeps the timestamp rule when the current facts cannot be read', async () => {
      const stored = await premiumFactsFingerprint(generatedPremium());
      maybeSingleMock.mockResolvedValue({ data: row(stored), error: null });
      fetchPremiumFactsMock.mockRejectedValue(new Error('offline'));
      officialsResultMock.mockResolvedValue({
        data: [{ created_at: '2026-11-30T03:00:00.000Z' }],
        error: null,
      });

      const info = await fetchPublishInfo('show-b');

      expect(info.factsChanged).toBeNull();
      expect(info.updatedAt).toBe('2026-11-30T03:00:00.000Z');
    });

    it('reads the shape without the fingerprint column before the migration is pushed', async () => {
      maybeSingleMock
        .mockResolvedValueOnce({
          data: null,
          error: {
            code: '42703',
            message: 'column shows.published_premium_fingerprint does not exist',
          },
        })
        .mockResolvedValueOnce({ data: row(null), error: null });

      await expect(fetchPublishInfo('show-b')).resolves.toMatchObject({
        versionedSchemaAvailable: true,
        factsChanged: null,
      });
      expect(selectMock.mock.calls.map(([columns]) => columns)[1]).toBe(
        'published_premium_path, published_premium_url, published_premium_at, updated_at, experience_is_published, style, experience_published_style'
      );
    });
  });

  it('recognizes retained flat legacy publication without signing it during metadata read', async () => {
    maybeSingleMock.mockResolvedValue({
      data: {
        published_premium_path: null,
        published_premium_url: 'https://legacy.example.test/show-b.pdf',
        published_premium_at: '2026-09-22T21:49:00.000Z',
        updated_at: '2026-09-22T21:49:00.000Z',
        experience_is_published: true,
      },
      error: null,
    });

    await expect(fetchPublishInfo('show-b')).resolves.toMatchObject({
      publishedPath: null,
      publishedLocator: 'https://legacy.example.test/show-b.pdf',
      hasPublishedPremium: true,
    });
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it.each(['PGRST204', '42703'])(
    'reads the legacy URL shape when the new column is missing with %s',
    async code => {
      maybeSingleMock
        .mockResolvedValueOnce({
          data: null,
          error: {
            code,
            message:
              code === 'PGRST204'
                ? "Could not find the 'published_premium_path' column of 'shows' in the schema cache"
                : 'column shows.published_premium_path does not exist',
          },
        })
        .mockResolvedValueOnce({
          data: {
            published_premium_url: 'https://legacy.example.test/show-b.pdf',
            published_premium_at: '2026-09-22T21:49:00.000Z',
            updated_at: '2026-09-22T21:49:00.000Z',
            experience_is_published: true,
          },
          error: null,
        });

      await expect(fetchPublishInfo('show-b')).resolves.toMatchObject({
        publishedPath: null,
        publishedLocator: 'https://legacy.example.test/show-b.pdf',
        hasPublishedPremium: true,
        versionedSchemaAvailable: false,
      });
      expect(invokeMock).not.toHaveBeenCalled();
      expect(selectMock.mock.calls.map(([columns]) => columns)).toEqual([
        'published_premium_path, published_premium_fingerprint, published_premium_url, published_premium_at, updated_at, experience_is_published, style, experience_published_style',
        'published_premium_url, published_premium_at, updated_at, experience_is_published, style, experience_published_style',
      ]);
    }
  );

  it('keeps committed status readable if the download endpoint is unavailable', async () => {
    maybeSingleMock.mockResolvedValue({
      data: {
        published_premium_path: 'show-b/artifact-1.pdf',
        published_premium_url: 'https://legacy.example.test/show-b.pdf',
        published_premium_at: '2026-05-09T12:00:00.000Z',
      },
      error: null,
    });
    invokeMock.mockRejectedValueOnce(new Error('endpoint is not deployed'));

    await expect(fetchPublishInfo('show-b')).resolves.toMatchObject({ hasPublishedPremium: true });
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it('does not retry a permission failure with the legacy projection', async () => {
    maybeSingleMock.mockResolvedValueOnce({
      data: null,
      error: { code: '42501', message: 'permission denied for table shows' },
    });

    await expect(fetchPublishInfo('show-b')).rejects.toMatchObject({ code: '42501' });
    expect(selectMock).toHaveBeenCalledTimes(1);
  });

  it("does not carry another show's publish state across a show navigation", () => {
    usePublishInfo('show-b', true);

    const options = mockUseQuery.mock.calls[0]?.[0] as {
      placeholderData?: (previous: unknown) => unknown;
    };

    expect(options.placeholderData).toEqual(expect.any(Function));
    expect(options.placeholderData?.({ publishedLocator: 'https://show-a.test/premium.pdf' })).toBe(
      undefined
    );
  });

  it('masks cached publish state until management scope is allowed', () => {
    usePublishInfo('show-b', false);

    const options = mockUseQuery.mock.calls[0]?.[0] as {
      enabled?: boolean;
      select?: (data: unknown) => unknown;
    };
    const cachedInfo = { publishedLocator: 'https://show-a.test/premium.pdf' };

    expect(options.enabled).toBe(false);
    expect(options.select?.(cachedInfo)).toBeUndefined();
  });

  it('restores cached publish state only after management scope resolves', () => {
    usePublishInfo('show-b', true);

    const options = mockUseQuery.mock.calls[0]?.[0] as {
      enabled?: boolean;
      select?: (data: unknown) => unknown;
    };
    const cachedInfo = { publishedLocator: 'https://show-b.test/premium.pdf' };

    expect(options.enabled).toBe(true);
    expect(options.select?.(cachedInfo)).toBe(cachedInfo);
  });
});
