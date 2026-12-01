import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';

const maybeSingleMock = vi.hoisted(() => vi.fn());
const officialsResultMock = vi.hoisted(() => vi.fn());
const fetchPremiumFactsMock = vi.hoisted(() => vi.fn());

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    from: vi.fn((table: string) => {
      if (table === 'show_officials') {
        const chain = {
          select: vi.fn(() => chain),
          eq: vi.fn(() => chain),
          order: vi.fn(() => chain),
          limit: vi.fn(() => officialsResultMock()),
        };
        return chain;
      }
      return { select: () => ({ eq: () => ({ maybeSingle: maybeSingleMock }) }) };
    }),
  },
}));
vi.mock('./fetchPremium', () => ({ fetchPremiumFacts: fetchPremiumFactsMock }));

import { generatedPremium } from './__tests__/fixtures/generatedPremium';
import { premiumFactsFingerprint } from './premiumFactsFingerprint';
import { fetchPublishInfo } from './usePublishInfo';

/**
 * MYK9-2645: Show Desk reads publish-info every minute all show day. The facts behind the
 * fingerprint verdict (an edge function and two more reads) are only fetched when the timestamp
 * rule says stale, and once per distinct (fingerprint, show row time, official change).
 */
describe('fetchPublishInfo facts verdict cost', () => {
  const PUBLISHED = '2026-11-30T02:46:45.000Z';
  const row = (fingerprint: string | null, updatedAt: string) => ({
    published_premium_path: 'show-b/artifact-1.pdf',
    published_premium_url: null,
    published_premium_at: PUBLISHED,
    updated_at: updatedAt,
    experience_is_published: true,
    published_premium_fingerprint: fingerprint,
  });
  let stored: string;
  let queryClient: QueryClient;

  beforeEach(async () => {
    stored = await premiumFactsFingerprint(generatedPremium());
    queryClient = new QueryClient();
    maybeSingleMock.mockReset();
    fetchPremiumFactsMock.mockReset().mockResolvedValue(generatedPremium());
    officialsResultMock.mockReset().mockResolvedValue({ data: [], error: null });
  });

  it('makes no facts fetch while the timestamps say current', async () => {
    maybeSingleMock.mockResolvedValue({
      data: row(stored, '2026-11-30T02:46:00.000Z'),
      error: null,
    });

    const info = await fetchPublishInfo('show-b', queryClient);

    expect(fetchPremiumFactsMock).not.toHaveBeenCalled();
    expect(info.factsChanged).toBeNull();
  });

  it('fetches the facts once for two reads with an unchanged key', async () => {
    maybeSingleMock.mockResolvedValue({
      data: row(stored, '2026-11-30T02:48:00.000Z'),
      error: null,
    });

    const first = await fetchPublishInfo('show-b', queryClient);
    const second = await fetchPublishInfo('show-b', queryClient);

    expect(first.factsChanged).toBe(false);
    expect(second.factsChanged).toBe(false);
    expect(fetchPremiumFactsMock).toHaveBeenCalledTimes(1);
  });

  it('fetches again after a write to the show row changes updated_at', async () => {
    maybeSingleMock.mockResolvedValueOnce({
      data: row(stored, '2026-11-30T02:48:00.000Z'),
      error: null,
    });
    await fetchPublishInfo('show-b', queryClient);
    maybeSingleMock.mockResolvedValueOnce({
      data: row(stored, '2026-11-30T03:10:00.000Z'),
      error: null,
    });
    await fetchPublishInfo('show-b', queryClient);

    expect(fetchPremiumFactsMock).toHaveBeenCalledTimes(2);
  });

  it('fetches again after a new official assignment', async () => {
    maybeSingleMock.mockResolvedValue({
      data: row(stored, '2026-11-30T02:48:00.000Z'),
      error: null,
    });
    await fetchPublishInfo('show-b', queryClient);
    officialsResultMock.mockResolvedValue({
      data: [{ created_at: '2026-11-30T03:20:00.000Z' }],
      error: null,
    });
    await fetchPublishInfo('show-b', queryClient);

    expect(fetchPremiumFactsMock).toHaveBeenCalledTimes(2);
  });

  it('does not keep a verdict from a failed facts read', async () => {
    maybeSingleMock.mockResolvedValue({
      data: row(stored, '2026-11-30T02:48:00.000Z'),
      error: null,
    });
    fetchPremiumFactsMock.mockRejectedValueOnce(new Error('offline'));

    expect((await fetchPublishInfo('show-b', queryClient)).factsChanged).toBeNull();
    expect((await fetchPublishInfo('show-b', queryClient)).factsChanged).toBe(false);
    expect(fetchPremiumFactsMock).toHaveBeenCalledTimes(2);
  });
});
