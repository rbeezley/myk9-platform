import { beforeEach, describe, expect, it } from 'vitest';
import { clearLegacyClubOnboardingDrafts } from '../legacyClubDraftCleanup';

describe('clearLegacyClubOnboardingDrafts', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('removes the old single key and every per-flow draft, and nothing else', () => {
    localStorage.setItem('myk9:club-onboarding-draft', '{}');
    localStorage.setItem('myk9:club-onboarding-draft:abc', '{}');
    localStorage.setItem('myk9:club-onboarding-draft:def', '{}');
    localStorage.setItem('myk9:club-onboarding-draft-other', 'keep');
    localStorage.setItem('unrelated', 'keep');

    clearLegacyClubOnboardingDrafts();

    expect(localStorage.getItem('myk9:club-onboarding-draft')).toBeNull();
    expect(localStorage.getItem('myk9:club-onboarding-draft:abc')).toBeNull();
    expect(localStorage.getItem('myk9:club-onboarding-draft:def')).toBeNull();
    expect(localStorage.getItem('myk9:club-onboarding-draft-other')).toBe('keep');
    expect(localStorage.getItem('unrelated')).toBe('keep');
  });
});
