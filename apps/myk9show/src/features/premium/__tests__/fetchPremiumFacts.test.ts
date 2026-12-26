import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchPremium, fetchPremiumFacts } from '../fetchPremium';
import { applyEditorCopyToPremium } from '../premiumEditorCopy';
import { generatedPremium } from './fixtures/generatedPremium';

const invokeMock = vi.hoisted(() => vi.fn());
const rpcMock = vi.hoisted(() => vi.fn());

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: { functions: { invoke: invokeMock }, rpc: rpcMock },
}));
vi.mock('../../../services/database/supabaseClient', () => ({
  supabase: { functions: { invoke: invokeMock }, rpc: rpcMock },
}));

describe('fetchPremiumFacts (MYK9-2244, MYK9-2055)', () => {
  beforeEach(() => {
    invokeMock.mockReset().mockResolvedValue({ data: generatedPremium(), error: null });
    rpcMock.mockReset().mockResolvedValue({ data: [], error: null });
  });

  it('still sends factsOnly so an older deployed function never runs a paid generation', async () => {
    await fetchPremiumFacts('show-1');
    expect(invokeMock).toHaveBeenCalledWith('generate-premium', {
      body: { show_id: 'show-1', factsOnly: true },
    });
  });

  it('a regeneration makes the same call', async () => {
    await fetchPremium('show-1');
    expect(invokeMock).toHaveBeenCalledWith('generate-premium', {
      body: { show_id: 'show-1', factsOnly: true },
    });
  });
});

describe('applyEditorCopyToPremium', () => {
  it('overlays only the narratives, supplemental fields and style', () => {
    const facts = generatedPremium();
    facts.show = { ...facts.show, maxTotalEntries: 60 };
    const copy = {
      style: 'poster',
      narratives: { showHours: 'Edited hours', trialInformation: 'Edited info' },
      supplemental: { ...facts.supplemental, hospitalityNotes: 'Coffee' },
    };

    const result = applyEditorCopyToPremium(facts, copy);

    expect(result.show).toEqual(facts.show);
    expect(result.trials).toBe(facts.trials);
    expect(result.secretary).toBe(facts.secretary);
    expect(result.style).toBe('poster');
    expect(result.narratives).toEqual(copy.narratives);
    expect(result.supplemental.hospitalityNotes).toBe('Coffee');
  });

  it('keeps the freshly generated venue info, which the editor cannot change (MYK9-3128)', () => {
    const fresh = {
      emergencyLine: '555-0199',
      hospitals: [{ name: 'New ER', address: '1 St', phone: '555-0150' }],
      campgrounds: [],
      restaurants: [],
      directions: 'North',
    };
    const facts = generatedPremium();
    facts.supplemental = { ...facts.supplemental, venueInfo: fresh };
    const stale = { ...facts.supplemental, venueInfo: { ...fresh, emergencyLine: 'old' } };
    const copy = { style: 'poster', narratives: facts.narratives, supplemental: stale };

    expect(applyEditorCopyToPremium(facts, copy).supplemental.venueInfo).toEqual(fresh);
    delete facts.supplemental.venueInfo;
    expect(applyEditorCopyToPremium(facts, copy).supplemental.venueInfo).toBeNull();
  });
});
