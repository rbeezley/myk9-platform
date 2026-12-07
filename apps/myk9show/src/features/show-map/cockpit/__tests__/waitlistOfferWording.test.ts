import { describe, expect, it } from 'vitest';
import { offerConfirmLine } from '../waitlistOfferWording';

const now = new Date('2026-12-07T15:00:00Z');

describe('offerConfirmLine', () => {
  it('names the email, the window and the deadline in the trial’s zone', () => {
    // Intl puts a narrow no-break space before AM/PM; the screen reads it as a space.
    expect(
      offerConfirmLine({
        dogName: 'Biscuit',
        joinedVia: 'online',
        windowHours: 48,
        timeZone: 'America/New_York',
        now,
      }).replace(/\u202f/g, ' ')
    ).toBe(
      "This emails the exhibitor and gives them 48 hours to pay (until Wed, Dec 9, 10:00 AM EST). If they don't pay in time, the offer ends and the spot opens again."
    );
  });

  it('says 1 hour, not 1 hours', () => {
    expect(
      offerConfirmLine({
        dogName: 'Biscuit',
        joinedVia: 'online',
        windowHours: 1,
        timeZone: null,
        now,
      })
    ).toContain('gives them 1 hour to pay');
  });

  it('holds the spot for a mail-in dog and promises no deadline', () => {
    const line = offerConfirmLine({
      dogName: 'Rex',
      joinedVia: 'mail_in',
      windowHours: 48,
      timeZone: null,
      now,
    });
    expect(line).toContain('Rex was entered by mail, so no payment link is sent');
    expect(line).not.toContain('(until');
  });
});
