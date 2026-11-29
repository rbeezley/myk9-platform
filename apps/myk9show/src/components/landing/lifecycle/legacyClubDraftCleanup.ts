// MYK9-2547: the club form no longer saves a draft, but the previous release left them in
// local storage (name, email, phone, message, under `myk9:club-onboarding-draft:<id>` and the
// older single key). Nothing reads them now; this only removes them, on every auth event, so a
// shared browser that held an unfinished request is cleared by the next visit or sign-out.

const LEGACY_DRAFT_KEY = 'myk9:club-onboarding-draft';

export function clearLegacyClubOnboardingDrafts(): void {
  try {
    const stale: string[] = [];
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (key === LEGACY_DRAFT_KEY || key?.startsWith(`${LEGACY_DRAFT_KEY}:`)) stale.push(key);
    }
    for (const key of stale) localStorage.removeItem(key);
  } catch {
    // Storage can be blocked; there is nothing to clear.
  }
}
