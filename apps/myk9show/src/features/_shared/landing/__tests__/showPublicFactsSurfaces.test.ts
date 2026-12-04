/**
 * MYK9-2635 (plan-one-rule-one-place Rule 2): one fixture show through every surface that prints
 * its public facts. The public page, the premium PDF, the confirmation, registration, show-changed
 * and decision emails and the calendar feed print the same club, venue, closing date and limit,
 * and the same fallbacks when a fact is missing.
 */
import { describe, expect, it } from 'vitest';
import type { Trial } from '@/components/trials/types/trial.types';
import type { Show } from '@/types/show-types';
import type { GeneratedPremium } from '@/types/premium-types';
import { buildLandingData } from '../landingData';
import { buildPremiumFacts } from '@/features/premium/premiumFacts';
import { generatedPremium } from '@/features/premium/__tests__/fixtures/generatedPremium';
import { buildLifecycleEmailDraft } from '@/features/lifecycle-emails/render';
import { premiumPublicFields } from '../../../../../../../supabase/functions/generate-premium/premiumPublicFields.ts';
import { buildConfirmationEmailData } from '../../../../../../../supabase/functions/send-confirmation-email/entryConfirmations.ts';
import {
  entry,
  show as confirmationShow,
} from '../../../../../../../supabase/functions/send-confirmation-email/entryConfirmationRunHarness.ts';
import { payAtShowLine } from '../../../../../../../supabase/functions/send-registration-email/registrationEmailHtml.ts';
import { renderShowChangedEmail } from '../../../../../../../supabase/functions/send-lifecycle-email/lifecycle-email-showChanged.ts';
import { feedVenue } from '../../../../../../../supabase/functions/calendar-feed/feedVenue.ts';
import { showPublicFacts } from '../../../../../../../supabase/functions/_shared/showPublicFacts.ts';

interface Fixture {
  clubName: string | null;
  venueName: string | null;
  location: string | null;
  closeDate: string | null;
}

const KNOWN: Fixture = {
  // The club's record differs from the organization field, which holds the registry.
  clubName: 'Prairie Scent Club',
  venueName: 'Expo Hall',
  location: '100 Trial Way, Tulsa, OK 74101',
  closeDate: '2027-01-10',
};

/** The club row unreadable, no venue and no closing date. */
const MISSING: Fixture = { clubName: null, venueName: null, location: null, closeDate: null };

const LIMIT = 120;

function surfaces(fixture: Fixture) {
  const row = {
    location: fixture.location,
    venue_name: fixture.venueName,
    address: null,
    city: null,
    state: null,
    zip_code: null,
    entry_close_date: fixture.closeDate,
    max_total_entries: LIMIT,
  };
  const club = fixture.clubName ? { name: fixture.clubName } : null;
  const facts = showPublicFacts(row, club);

  const appShow = {
    id: 'show-1',
    name: 'Prairie Classic',
    organization: 'AKC',
    clubName: fixture.clubName ?? '',
    location: fixture.location ?? '',
    venueName: fixture.venueName ?? undefined,
    startDate: '2027-02-06',
    endDate: '2027-02-06',
    entryOpenDate: '2026-12-01',
    entryCloseDate: fixture.closeDate ?? '',
    maxTotalEntries: LIMIT,
    preEntryFee: '25',
  } as Show;
  const trial = {
    id: 'trial-1',
    showId: 'show-1',
    name: 'Trial 1',
    trialNumber: '1',
    trialDate: '2027-02-06',
    registryId: 'UKC',
  } as unknown as Trial;
  const page = buildLandingData(appShow, trial, [trial], 0);

  const fields = premiumPublicFields(row, club);
  const base = generatedPremium();
  const premiumData: GeneratedPremium = {
    ...base,
    org: 'UKC',
    show: {
      ...base.show,
      venue: fields.venue,
      entryCloseDate: fixture.closeDate,
      maxTotalEntries: LIMIT,
    },
    club: { ...base.club, name: fields.clubName },
  };
  const premium = buildPremiumFacts(premiumData);

  const confirmation = buildConfirmationEmailData({
    show: confirmationShow({
      organization: 'AKC',
      clubs: club,
      venue_name: fixture.venueName,
      location: fixture.location,
      address: null,
      city: null,
      state: null,
      zip_code: null,
    }),
    entries: [entry()],
    recipient: null,
    judgeByClass: new Map(),
    confirmationNumber: 'R-1',
    siteUrl: null,
  });

  const changed = renderShowChangedEmail({
    show: {
      id: 'show-1',
      name: 'Prairie Classic',
      status: 'published',
      venue_name: fixture.venueName,
      location: fixture.location,
      address: null,
      city: null,
      state: null,
      zip_code: null,
    },
    recipientName: 'Ada',
  });

  const decision = buildLifecycleEmailDraft({
    stepType: 'accepted',
    show: {
      name: 'Prairie Classic',
      startDate: '2027-02-06',
      location: fixture.location,
      venueName: fixture.venueName,
    },
    recipient: { name: 'Ada', email: 'ada@example.com' },
    entry: { dogName: 'Rex', className: 'Novice Containers', armbandNumber: '101' },
  });

  return { facts, page, premium, confirmation, changed, decision, row };
}

describe('every surface prints the same public facts (MYK9-2635)', () => {
  it('prints the same club, venue, closing date and limit', () => {
    const { facts, page, premium, confirmation, changed, decision, row } = surfaces(KNOWN);
    const oneLine = 'Expo Hall, 100 Trial Way, Tulsa, OK 74101';
    expect(facts.venueOneLine).toBe(oneLine);

    expect(page.clubName).toBe('Prairie Scent Club');
    expect(premium.club).toBe('Prairie Scent Club');
    expect(confirmation.clubName).toBe('Prairie Scent Club');
    expect(payAtShowLine('check', facts.clubName)).toContain('payable to Prairie Scent Club');

    expect(page.venueAddress).toBe(oneLine);
    expect(premium.venue).toBe(oneLine);
    expect(feedVenue(row)).toBe(oneLine);
    expect(confirmation.venue).toBe('Expo Hall\n100 Trial Way, Tulsa, OK 74101');
    expect(changed.body).toContain('Venue:\nExpo Hall\n100 Trial Way, Tulsa, OK 74101');
    expect(JSON.stringify(decision)).toContain(oneLine);

    expect(page.entryCloseDate).toBe('2027-01-10');
    expect(premium.entry.closes).toContain('January 10, 2027');

    expect(page.entryLimit).toBe(LIMIT);
    expect(premium.entryLimit).toBe(`Total entry limit: ${LIMIT} entries.`);
  });

  it('prints the same fallback when the club, venue and closing date are missing', () => {
    const { page, premium, confirmation, changed, decision, row } = surfaces(MISSING);

    expect(page.clubName).toBe('the host club');
    expect(premium.club).toBe('the host club');
    expect(confirmation.clubName).toBe('the host club');
    expect(payAtShowLine('check', undefined)).toContain('payable to the host club');

    expect(page.venueAddress).toBe('Venue to be announced');
    expect(premium.venue).toBe('Venue to be announced');
    expect(feedVenue(row)).toBe('Venue to be announced');
    expect(confirmation.venue).toBe('Venue to be announced');
    expect(changed.body).toContain('Venue:\nVenue to be announced');
    // The decision emails' callers load no venue, so they say nothing rather than guess.
    expect(JSON.stringify(decision)).not.toContain('Venue to be announced');

    expect(page.entryCloseDate).toBeNull();
    expect(premium.entry.closes).toBeNull();

    // The registry's own statements name the AKC; the club name never does.
    for (const clubName of [page.clubName, premium.club, confirmation.clubName]) {
      expect(clubName).not.toMatch(/Kennel Club|^AKC$/i);
    }
  });
});

describe('fallbacks stay prose (Codex round 1 on #4839)', () => {
  const trial = {
    id: 'trial-1',
    showId: 'show-1',
    name: 'Trial 1',
    trialNumber: '1',
    trialDate: '2027-02-06',
    registryId: 'AKC',
  } as unknown as Trial;

  it('prints a deliberate $0 first-entry fee on the public page', () => {
    const free = { id: 'show-1', name: 'Free Fun Match', preEntryFee: '0' } as Show;
    expect(buildLandingData(free, trial, [trial], 0).fees).toEqual([
      { label: 'First entry', amount: '$0.00' },
    ]);
    const unset = { id: 'show-1', name: 'No Fee Yet', preEntryFee: '' } as Show;
    expect(buildLandingData(unset, trial, [trial], 0).fees).toEqual([]);
  });

  it('marks the fallback club name as unknown, so no initials are made from it', () => {
    const noClub = { id: 'show-1', name: 'Prairie Classic', clubName: '' } as Show;
    const page = buildLandingData(noClub, trial, [trial], 0);
    expect(page.clubName).toBe('the host club');
    expect(page.clubKnown).toBe(false);
    const named = { id: 'show-1', name: 'Prairie Classic', clubName: 'myK9 Club' } as Show;
    expect(buildLandingData(named, trial, [trial], 0).clubKnown).toBe(true);
  });
});
