import { beforeEach, describe, expect, it, vi } from 'vitest';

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
 * MYK9-2645: the facts behind the fingerprint verdict (an edge function and two more reads) are
 * fetched only when the timestamp rule says stale, and fresh on every such read: most printed
 * facts (fees, classes, judges) never touch the shows row, so a remembered verdict could not
 * tell it had gone out of date.
 */
describe('fetchPublishInfo facts verdict', () => {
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

  beforeEach(async () => {
    stored = await premiumFactsFingerprint(generatedPremium());
    maybeSingleMock.mockReset();
    fetchPremiumFactsMock.mockReset().mockResolvedValue(generatedPremium());
    officialsResultMock.mockReset().mockResolvedValue({ data: [], error: null });
  });

  it('reads the facts once while the timestamps say current, and keeps the verdict', async () => {
    maybeSingleMock.mockResolvedValue({
      data: row(stored, '2026-11-30T02:46:00.000Z'),
      error: null,
    });

    const first = await fetchPublishInfo('show-current');
    const second = await fetchPublishInfo('show-current');

    expect(first.factsChanged).toBe(false);
    expect(second.factsChanged).toBe(false);
    expect(fetchPremiumFactsMock).toHaveBeenCalledTimes(1);
  });

  it('offers republish for a premium published before the entry times, show row unchanged', async () => {
    const publishedBefore = generatedPremium();
    publishedBefore.show.entryOpenDate = '2026-04-01';
    publishedBefore.show.entryCloseDate = '2026-05-15';
    const oldFingerprint = await premiumFactsFingerprint(publishedBefore);
    const nowPremium = structuredClone(publishedBefore);
    nowPremium.show.entryOpenTime = '00:00:00';
    nowPremium.show.entryCloseTime = '23:59:00';
    nowPremium.show.entryWindowTimeZone = 'America/New_York';
    fetchPremiumFactsMock.mockResolvedValue(nowPremium);
    maybeSingleMock.mockResolvedValue({
      data: row(oldFingerprint, '2026-11-30T02:46:00.000Z'),
      error: null,
    });

    expect((await fetchPublishInfo('show-rollout')).factsChanged).toBe(true);
  });

  it('sees a fee edit made after the show was published, with the show row unchanged', async () => {
    maybeSingleMock.mockResolvedValue({
      data: row(stored, '2026-11-30T02:48:00.000Z'),
      error: null,
    });
    expect((await fetchPublishInfo('show-b')).factsChanged).toBe(false);

    const edited = generatedPremium();
    edited.show.preEntryFee = 35;
    fetchPremiumFactsMock.mockResolvedValue(edited);

    expect((await fetchPublishInfo('show-b')).factsChanged).toBe(true);
  });

  it('reports unknown when the facts cannot be read, then recovers', async () => {
    maybeSingleMock.mockResolvedValue({
      data: row(stored, '2026-11-30T02:48:00.000Z'),
      error: null,
    });
    fetchPremiumFactsMock.mockRejectedValueOnce(new Error('offline'));

    expect((await fetchPublishInfo('show-b')).factsChanged).toBeNull();
    expect((await fetchPublishInfo('show-b')).factsChanged).toBe(false);
  });
});
