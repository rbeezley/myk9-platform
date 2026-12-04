import { describe, expect, it } from 'vitest';
import {
  HOST_CLUB_FALLBACK,
  VENUE_TO_BE_ANNOUNCED,
  normalizeEntryLimit,
  printableDayOfFee,
  publicClubName,
  showPublicFacts,
} from './showPublicFacts.ts';

describe('showPublicFacts', () => {
  it('names the club by its record, never the organization field', () => {
    const facts = showPublicFacts(
      { location: '100 Trial Way, Tulsa, OK 74101', venue_name: 'Expo Hall' },
      { name: 'Prairie Scent Club' },
      'Old Saved Name'
    );
    expect(facts.clubName).toBe('Prairie Scent Club');
    expect(facts.clubKnown).toBe(true);
  });

  it('falls back to the saved club name, then to "the host club"', () => {
    expect(publicClubName(null, 'Prairie Scent Club')).toBe('Prairie Scent Club');
    expect(publicClubName({ name: '  ' }, '')).toBe(HOST_CLUB_FALLBACK);
    const facts = showPublicFacts({}, null);
    expect(facts.clubName).toBe('the host club');
    expect(facts.clubKnown).toBe(false);
  });

  it('builds the venue from the typed address, adding a venue name it does not mention', () => {
    const facts = showPublicFacts(
      { location: '100 Trial Way\nTulsa, OK 74101', venue_name: 'Expo Hall' },
      null
    );
    expect(facts.venueLines).toEqual(['Expo Hall', '100 Trial Way', 'Tulsa, OK 74101']);
    expect(facts.venue).toBe('Expo Hall\n100 Trial Way\nTulsa, OK 74101');
    expect(facts.venueOneLine).toBe('Expo Hall, 100 Trial Way, Tulsa, OK 74101');
    expect(facts.venueKnown).toBe(true);
  });

  it('uses the separate address columns when nothing was typed', () => {
    const facts = showPublicFacts(
      { location: null, venue_name: 'Expo Hall', city: 'Tulsa', state: 'OK', zip_code: '74101' },
      null
    );
    expect(facts.venueOneLine).toBe('Expo Hall, Tulsa, OK 74101');
  });

  it('says "Venue to be announced" when the show has no venue', () => {
    const facts = showPublicFacts({ location: '  ', venue_name: null }, null);
    expect(facts.venueLines).toEqual([]);
    expect(facts.venue).toBe(VENUE_TO_BE_ANNOUNCED);
    expect(facts.venueOneLine).toBe(VENUE_TO_BE_ANNOUNCED);
    expect(facts.venueKnown).toBe(false);
  });

  it("prints the show's closing date, or nothing", () => {
    expect(showPublicFacts({ entry_close_date: '2027-01-10' }, null).entryCloseDate).toBe(
      '2027-01-10'
    );
    expect(showPublicFacts({ entry_close_date: '' }, null).entryCloseDate).toBeNull();
    expect(showPublicFacts(null, null).entryCloseDate).toBeNull();
  });

  it('prints a limit and fees only when they are above 0', () => {
    const facts = showPublicFacts(
      { max_total_entries: '120', pre_entry_fee: '25', day_of_show_fee: 0 },
      null
    );
    expect(facts.entryLimit).toBe(120);
    expect(facts.preEntryFee).toBe(25);
    expect(facts.dayOfFee).toBeNull();
    expect(normalizeEntryLimit(0)).toBeNull();
    expect(normalizeEntryLimit(2.5)).toBeNull();
    expect(printableDayOfFee('$1,035.50')).toBe(1035.5);
    expect(printableDayOfFee('')).toBeNull();
  });

  it('keeps a deliberate $0 first-entry fee, unlike the day-of fee', () => {
    expect(showPublicFacts({ pre_entry_fee: '0', day_of_show_fee: '0' }, null)).toMatchObject({
      preEntryFee: 0,
      dayOfFee: null,
    });
    expect(showPublicFacts({ pre_entry_fee: '' }, null).preEntryFee).toBeNull();
    expect(showPublicFacts({ pre_entry_fee: null }, null).preEntryFee).toBeNull();
  });
});
