import { beforeEach, describe, expect, it, vi } from 'vitest';
import { publishExperience } from '@/features/experience/publishExperience';
import { fetchPremium, fetchPremiumFacts } from '../fetchPremium';
import { premiumFactsFingerprint } from '../premiumFactsFingerprint';
import { parseGeneratedPremium } from '../premiumPublishSchema';
import type { PremiumPublishAttempt } from '../premiumPublishIntent';
import { generatedPremium } from './fixtures/generatedPremium';

const invokeMock = vi.hoisted(() => vi.fn());
const rpcMock = vi.hoisted(() => vi.fn());
const uploadMock = vi.hoisted(() => vi.fn());

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: { functions: { invoke: invokeMock }, rpc: rpcMock },
}));
vi.mock('../../../services/database/supabaseClient', () => ({
  supabase: { functions: { invoke: invokeMock }, rpc: rpcMock },
}));
vi.mock('@/features/premium/publishPremium', () => ({ publishPremium: uploadMock }));

/**
 * MYK9-2645: the fingerprint stored at publish and the one taken when the card reads the show
 * are compared, so they must come from the same shape of premium. The publish path generates
 * with fetchPremium and parses the result; the card's read is fetchPremiumFacts.
 */
describe('premium fingerprint: publish time and read time', () => {
  beforeEach(() => {
    invokeMock.mockReset().mockResolvedValue({ data: generatedPremium(), error: null });
    rpcMock.mockReset();
    uploadMock.mockReset().mockResolvedValue({ path: 'show-1/artifact-1.pdf' });
  });

  it('stores the fingerprint the card computes for an unchanged show', async () => {
    rpcMock.mockImplementation(async (name: string) =>
      name === 'publish_premium_artifact'
        ? {
            data: {
              publishedAt: '2026-11-30T02:46:45.000Z',
              premiumUrl: 'https://example.test/show-1/artifact-1.pdf',
            },
            error: null,
          }
        : { data: [], error: null }
    );
    const premium = parseGeneratedPremium(await fetchPremium('show-1'));
    const attempt: PremiumPublishAttempt = {
      schemaVersion: 4,
      mode: 'generated',
      intentKey: 'generated-current-sources',
      showId: 'show-1',
      publisherId: 'user-1',
      fingerprint: 'intent',
      intent: { premium, inkSaver: false },
      artifactId: 'artifact-1',
      publishVersion: 1,
    };

    await publishExperience({ showId: 'show-1', attempt });

    const stored = rpcMock.mock.calls.find(([name]) => name === 'publish_premium_artifact')?.[1]
      ?.p_premium_fingerprint;
    expect(stored).toBe(await premiumFactsFingerprint(await fetchPremiumFacts('show-1')));
  });
});
