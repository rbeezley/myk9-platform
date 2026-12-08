import { describe, it, expect } from 'vitest';
import {
  buildClubAccountRequest,
  normalizeClubWebsite,
  CLUB_PRODUCT_DESCRIPTION,
  type ClubAccountFacts,
} from './clubAccountParams';

const facts: ClubAccountFacts = {
  clubId: 'club-1',
  clubName: '  Heartland Scent Work Club  ',
  clubWebsite: 'heartlandscent.org',
  contactEmail: 'treasurer@example.com',
  hasEin: true,
};

describe('buildClubAccountRequest (MYK9-1954, MYK9-1955)', () => {
  it('creates a transfers-only recipient with the Express Dashboard and platform responsibilities', () => {
    const body = buildClubAccountRequest(facts);
    expect(body).toMatchObject({
      contact_email: 'treasurer@example.com',
      dashboard: 'express',
      configuration: {
        recipient: { capabilities: { stripe_balance: { stripe_transfers: { requested: true } } } },
      },
      defaults: {
        currency: 'usd',
        responsibilities: { fees_collector: 'application', losses_collector: 'application' },
      },
      metadata: { club_id: 'club-1' },
    });
    // Recipient only: no merchant configuration, so no card_payments, MCC or statement descriptor.
    expect(body.configuration).not.toHaveProperty('merchant');
  });

  it('never puts losses on Stripe', () => {
    for (const hasEin of [true, false, undefined]) {
      const body = buildClubAccountRequest({ ...facts, hasEin }) as {
        defaults: { responsibilities: { losses_collector: string } };
      };
      expect(body.defaults.responsibilities.losses_collector).toBe('application');
    }
  });

  it('with an EIN: a non-profit, its name as the starting legal name, and the description', () => {
    expect(buildClubAccountRequest(facts)).toMatchObject({
      display_name: 'Heartland Scent Work Club',
      identity: {
        country: 'us',
        entity_type: 'non_profit',
        business_details: { registered_name: 'Heartland Scent Work Club' },
      },
      defaults: {
        profile: {
          doing_business_as: 'Heartland Scent Work Club',
          business_url: 'https://heartlandscent.org/',
          product_description: CLUB_PRODUCT_DESCRIPTION,
        },
      },
    });
  });

  it('without an EIN: an individual, and no business legal name', () => {
    const body = buildClubAccountRequest({ ...facts, hasEin: false }) as {
      identity: Record<string, unknown>;
    };
    expect(body.identity).toEqual({ country: 'us', entity_type: 'individual' });
  });

  it('unanswered: no business type, so Stripe asks as before', () => {
    const body = buildClubAccountRequest({ ...facts, hasEin: undefined }) as {
      identity: Record<string, unknown>;
    };
    expect(body.identity).toEqual({ country: 'us' });
  });

  it('leaves out a blank name and a missing website', () => {
    const body = buildClubAccountRequest({ ...facts, clubName: '  ', clubWebsite: null }) as {
      identity: Record<string, unknown>;
      defaults: { profile: Record<string, unknown> };
    };
    expect(body).not.toHaveProperty('display_name');
    expect(body.identity).not.toHaveProperty('business_details');
    expect(body.defaults.profile).toEqual({ product_description: CLUB_PRODUCT_DESCRIPTION });
  });

  it('omitWebsite drops the website only', () => {
    const body = buildClubAccountRequest(facts, { omitWebsite: true }) as {
      defaults: { profile: Record<string, unknown> };
    };
    expect(body.defaults.profile).not.toHaveProperty('business_url');
    expect(body.defaults.profile.doing_business_as).toBe('Heartland Scent Work Club');
  });
});

describe('normalizeClubWebsite', () => {
  it.each([
    ['heartlandscent.org', 'https://heartlandscent.org/'],
    [' https://www.club.org/trials ', 'https://www.club.org/trials'],
    ['http://club.org', 'http://club.org/'],
  ])('%j -> %j', (raw, expected) => {
    expect(normalizeClubWebsite(raw)).toBe(expected);
  });

  it.each([
    null,
    undefined,
    '',
    '   ',
    'localhost',
    'ftp://club.org',
    'not a url',
    'https://u:p@club.org',
  ])('drops %j', raw => {
    expect(normalizeClubWebsite(raw)).toBeNull();
  });
});
