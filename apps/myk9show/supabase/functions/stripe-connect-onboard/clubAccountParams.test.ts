import { describe, it, expect } from 'vitest';
import {
  buildClubAccountRequest,
  normalizeClubWebsite,
  CLUB_MCC,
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
  it('uses controller properties equal to Express, not the legacy type', () => {
    const params = buildClubAccountRequest(facts);
    expect(params).toMatchObject({
      country: 'US',
      controller: {
        stripe_dashboard: { type: 'express' },
        fees: { payer: 'application' },
        losses: { payments: 'application' },
      },
      capabilities: { card_payments: { requested: true }, transfers: { requested: true } },
      metadata: { club_id: 'club-1' },
    });
    expect(params).not.toHaveProperty('type');
  });

  it('never puts losses on Stripe', () => {
    for (const hasEin of [true, false, undefined]) {
      expect(buildClubAccountRequest({ ...facts, hasEin }).controller.losses.payments).toBe(
        'application'
      );
    }
  });

  it('with an EIN: non-profit, the club name as a starting legal name, industry and description', () => {
    expect(buildClubAccountRequest(facts)).toMatchObject({
      business_type: 'non_profit',
      company: { name: 'Heartland Scent Work Club' },
      email: 'treasurer@example.com',
      business_profile: {
        name: 'Heartland Scent Work Club',
        mcc: CLUB_MCC,
        url: 'https://heartlandscent.org/',
        product_description: CLUB_PRODUCT_DESCRIPTION,
      },
    });
    expect(CLUB_MCC).toBe('8699');
  });

  it('without an EIN: an individual, and no company', () => {
    const params = buildClubAccountRequest({ ...facts, hasEin: false });
    expect(params.business_type).toBe('individual');
    expect(params).not.toHaveProperty('company');
    expect(params.business_profile.name).toBe('Heartland Scent Work Club');
  });

  it('unanswered: no business type, so Stripe asks as before', () => {
    const params = buildClubAccountRequest({ ...facts, hasEin: undefined });
    expect(params).not.toHaveProperty('business_type');
    expect(params).not.toHaveProperty('company');
  });

  it('leaves out a blank name, email and a missing website', () => {
    const params = buildClubAccountRequest({
      ...facts,
      clubName: '  ',
      clubWebsite: null,
      contactEmail: null,
    });
    expect(params).not.toHaveProperty('company');
    expect(params).not.toHaveProperty('email');
    expect(params.business_profile).toEqual({
      mcc: CLUB_MCC,
      product_description: CLUB_PRODUCT_DESCRIPTION,
    });
  });

  it('omitWebsite drops the website only', () => {
    const params = buildClubAccountRequest(facts, { omitWebsite: true });
    expect(params.business_profile).not.toHaveProperty('url');
    expect(params.business_profile.name).toBe('Heartland Scent Work Club');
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
