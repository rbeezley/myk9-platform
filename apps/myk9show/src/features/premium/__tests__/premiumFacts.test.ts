import { describe, it, expect } from 'vitest';
import { generatedPremium } from './fixtures/generatedPremium';
import type { GeneratedPremium } from '@/types/premium-types';
import {
  PREMIUM_FACT_CATALOG,
  AKC_EVENT_COMMITTEE_MINIMUM,
  buildCommitteeFacts,
  buildOfficerFacts,
  buildPremiumFacts,
  pickSupplementalFacts,
  formatPhone,
} from '../premiumFacts';

describe('premiumFacts', () => {
  it('lists each fact once', () => {
    const ids = PREMIUM_FACT_CATALOG.map(f => f.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('formats a date range, payment methods and phones once for every style', () => {
    const premium = generatedPremium();
    premium.show.acceptChecks = true;
    premium.show.acceptCash = true;
    premium.secretary.phone = '9185550000';
    const facts = buildPremiumFacts(premium);
    expect(facts.fees.paymentMethods).toEqual(['Credit/Debit Card', 'Checks', 'Cash']);
    expect(facts.secretary.phone).toBe(formatPhone('9185550000'));
    expect(facts.dateRange).toContain('–');
    expect(facts.club).toBe('Bluegrass KC');
  });

  describe('official mailing addresses (MYK9-2065)', () => {
    it('carries the address the club typed for the Secretary and the Chair, trimmed', () => {
      const premium = generatedPremium();
      premium.secretary.mailingAddress = '  PO Box 9\nTulsa, OK  ';
      premium.officials.chairman = {
        name: 'Bob Jones',
        email: null,
        phone: null,
        mailingAddress: 'PO Box 77',
      };
      const facts = buildPremiumFacts(premium);
      expect(facts.secretary.mailingAddress).toBe('PO Box 9\nTulsa, OK');
      expect(facts.chair?.mailingAddress).toBe('PO Box 77');
    });

    it('is null, never a placeholder, when empty, blank or absent on an older premium', () => {
      const premium = generatedPremium();
      premium.secretary.mailingAddress = '   ';
      premium.officials.chairman = { name: 'Bob Jones', email: null, phone: null };
      const facts = buildPremiumFacts(premium);
      expect(facts.secretary.mailingAddress).toBeNull();
      expect(facts.chair?.mailingAddress).toBeNull();
    });
  });

  describe('accepted payment methods', () => {
    const methods = (checks: boolean, cash: boolean) => {
      const premium = generatedPremium();
      premium.show.acceptChecks = checks;
      premium.show.acceptCash = cash;
      return buildPremiumFacts(premium).fees.paymentMethods;
    };

    it('lists card alone for a card-only show', () => {
      expect(methods(false, false)).toEqual(['Credit/Debit Card']);
    });

    it('lists card with check', () => {
      expect(methods(true, false)).toEqual(['Credit/Debit Card', 'Checks']);
    });

    it('lists card with cash', () => {
      expect(methods(false, true)).toEqual(['Credit/Debit Card', 'Cash']);
    });

    it('lists card with check and cash', () => {
      expect(methods(true, true)).toEqual(['Credit/Debit Card', 'Checks', 'Cash']);
    });
  });

  it('falls back to "the host club" and "Venue to be announced" (MYK9-2635)', () => {
    const premium = generatedPremium();
    premium.club.name = null;
    premium.show.venue = null;
    const facts = buildPremiumFacts(premium);
    expect(facts.club).toBe('the host club');
    expect(facts.venue).toBe('Venue to be announced');
  });

  it('normalises a missing supplemental slice to empty facts', () => {
    expect(pickSupplementalFacts(undefined)).toEqual({
      vetClinic: null,
      accommodations: [],
      coverImageUrl: null,
      hospitalityNotes: null,
      awardsDescription: null,
      additionalNotes: null,
    });
  });
});

describe('buildOfficerFacts (MYK9-2045)', () => {
  it('lists "Title: Name" in the Officers list position order, Club secretary for secretary', () => {
    expect(
      buildOfficerFacts([
        { position: 'board_member', name: 'Zed Board' },
        { position: 'secretary', name: 'Sam Typed' },
        { position: 'board_member', name: 'Abe Board' },
        { position: 'president', name: 'Pat President' },
      ])
    ).toEqual([
      { title: 'President', name: 'Pat President' },
      { title: 'Club secretary', name: 'Sam Typed' },
      { title: 'Board Member', name: 'Abe Board' },
      { title: 'Board Member', name: 'Zed Board' },
    ]);
  });

  it('prints nothing for no officers, blank names or an unknown position', () => {
    expect(buildOfficerFacts(undefined)).toEqual([]);
    expect(buildOfficerFacts([])).toEqual([]);
    expect(
      buildOfficerFacts([
        { position: 'president', name: '  ' },
        { position: 'janitor', name: 'Nobody' },
      ])
    ).toEqual([]);
  });

  it('puts the club officers on the facts every style prints from', () => {
    const premium = generatedPremium();
    premium.officers = [{ position: 'treasurer', name: 'Tia Treasurer' }];
    expect(buildPremiumFacts(premium).officers).toEqual([
      { title: 'Treasurer', name: 'Tia Treasurer' },
    ]);
    expect(buildPremiumFacts(generatedPremium()).officers).toEqual([]);
  });
});

describe('Event Committee facts (MYK9-2064)', () => {
  it('trims names, keeps the list order and drops blanks', () => {
    expect(buildCommitteeFacts(['  Pat Chair ', '', '   ', 'Sam Typed'])).toEqual([
      'Pat Chair',
      'Sam Typed',
    ]);
    expect(buildCommitteeFacts(undefined)).toEqual([]);
    expect(buildCommitteeFacts([])).toEqual([]);
  });

  it('puts the committee on the facts every style prints from, [] when none', () => {
    const premium = generatedPremium();
    premium.committee = ['Pat Chair', 'Sam Typed'];
    expect(buildPremiumFacts(premium).committee).toEqual(['Pat Chair', 'Sam Typed']);
    expect(buildPremiumFacts(generatedPremium()).committee).toEqual([]);
  });

  it('marks the committee required for AKC with a minimum of five, for the checklist to read', () => {
    const entry = PREMIUM_FACT_CATALOG.find(f => f.id === 'committee');
    expect(entry?.requiredBy).toEqual(['AKC']);
    expect(entry?.minimumBy).toEqual({ AKC: 5 });
    expect(AKC_EVENT_COMMITTEE_MINIMUM).toBe(5);
  });
});

describe('judge facts (MYK9-2067)', () => {
  function premiumWithJudges(judges: NonNullable<GeneratedPremium['trials'][number]['judges']>) {
    const premium = generatedPremium();
    premium.trials = [
      {
        name: 'Saturday',
        date: '2026-05-01',
        startTime: null,
        eventNumber: null,
        type: 'Scent Work',
        judges,
        classes: [
          { element: 'Interior', level: 'Advanced', section: null },
          { element: 'Container', level: 'Novice', section: 'A' },
        ],
      },
    ];
    return premium;
  }

  it('carries the residence and only the classes this trial runs, in its progression order', () => {
    const facts = buildPremiumFacts(
      premiumWithJudges([
        {
          name: 'Jane Smith',
          residence: ' Springfield, IL ',
          classes: ['Interior Advanced', 'Container Novice A', 'Vehicle Master'],
        },
      ])
    );
    expect(facts.trials[0]?.judges).toEqual([
      {
        name: 'Jane Smith',
        residence: 'Springfield, IL',
        affiliation: null,
        classes: ['Container Novice A', 'Interior Advanced'],
      },
    ]);
  });

  it('gives a judge with no city a null residence and a judge with no assignment no classes', () => {
    const facts = buildPremiumFacts(
      premiumWithJudges([
        { name: 'No City', residence: null, classes: ['Container Novice A'] },
        { name: 'Blank City', residence: '  ', classes: [] },
        { name: 'Old Row' },
      ])
    );
    expect(facts.trials[0]?.judges).toEqual([
      { name: 'No City', residence: null, affiliation: null, classes: ['Container Novice A'] },
      { name: 'Blank City', residence: null, affiliation: null, classes: [] },
      { name: 'Old Row', residence: null, affiliation: null, classes: [] },
    ]);
  });

  it('keeps no class line for a show-level judge, who is published with an empty class list', () => {
    const facts = buildPremiumFacts(
      premiumWithJudges([{ name: 'Every Class', residence: 'Austin, TX', classes: [] }])
    );
    expect(facts.trials[0]?.judges[0]?.classes).toEqual([]);
  });
});

describe('entry window day, time and zone (MYK9-2678)', () => {
  function withWindow(
    open: string | null | undefined,
    close: string | null | undefined,
    zone: string | null | undefined
  ): GeneratedPremium {
    const premium = generatedPremium();
    premium.show.entryOpenDate = '2026-12-01';
    premium.show.entryCloseDate = '2026-12-05';
    premium.show.entryOpenTime = open;
    premium.show.entryCloseTime = close;
    premium.show.entryWindowTimeZone = zone;
    return premium;
  }

  it('prints the day, the time and the zone', () => {
    const { entry } = buildPremiumFacts(withWindow('08:00:00', '17:30', 'America/Chicago'));
    expect(entry.opens).toBe('Tuesday, December 1, 2026, 8:00 AM Central');
    expect(entry.closes).toBe('Saturday, December 5, 2026, 5:30 PM Central');
  });

  it('prints midnight and 11:59 PM, never leaving them out', () => {
    const { entry } = buildPremiumFacts(withWindow('00:00:00', '23:59:00', null));
    expect(entry.opens).toBe('Tuesday, December 1, 2026, 12:00 AM Eastern');
    expect(entry.closes).toBe('Saturday, December 5, 2026, 11:59 PM Eastern');
  });

  it('names each US zone in plain words', () => {
    const zones = {
      'America/New_York': 'Eastern',
      'America/Chicago': 'Central',
      'America/Denver': 'Mountain',
      'America/Phoenix': 'Mountain (Arizona)',
      'America/Los_Angeles': 'Pacific',
      'America/Anchorage': 'Alaska',
    };
    for (const [zone, name] of Object.entries(zones)) {
      expect(buildPremiumFacts(withWindow('09:00', '17:00', zone)).entry.closes).toBe(
        `Saturday, December 5, 2026, 5:00 PM ${name}`
      );
    }
  });

  it('keeps a summer Arizona deadline apart from Denver, which is an hour ahead', () => {
    const summer = (zone: string) => {
      const premium = withWindow('09:00', '17:00', zone);
      premium.show.entryCloseDate = '2026-07-10';
      return buildPremiumFacts(premium).entry.closes;
    };
    expect(summer('America/Denver')).toBe('Friday, July 10, 2026, 5:00 PM Mountain');
    expect(summer('America/Phoenix')).toBe('Friday, July 10, 2026, 5:00 PM Mountain (Arizona)');
  });

  it('reads an unrecognised zone as the Eastern default the server uses', () => {
    expect(buildPremiumFacts(withWindow('09:00', '17:00', 'Mars/Olympus')).entry.closes).toBe(
      'Saturday, December 5, 2026, 5:00 PM Eastern'
    );
  });

  it('keeps the day alone on a premium generated before the times existed', () => {
    const { entry } = buildPremiumFacts(withWindow(undefined, undefined, undefined));
    expect(entry.opens).toBe('Tuesday, December 1, 2026');
    expect(entry.closes).toBe('Saturday, December 5, 2026');
  });

  it('states the early-discount end day beside the day-of entry line (MYK9-3085)', () => {
    const premium = withWindow('09:00', '17:00', 'America/Chicago');
    premium.show.acceptsDayOfEntries = true;
    premium.show.earlyDiscountEndsOn = '2026-11-20';
    premium.trials = [
      {
        name: 'Saturday',
        date: '2026-12-12',
        startTime: null,
        eventNumber: null,
        type: 'Scent Work',
        judges: [],
        classes: [],
      },
    ];
    expect(buildPremiumFacts(premium).entry.dayOfEntries).toMatch(
      /^Day-of-trial entries are accepted\..* The early-entry discount ends Friday, November 20, 2026\.$/
    );
  });

  it('leaves out an early-discount end that falls after the first trial (MYK9-3085)', () => {
    const premium = withWindow('09:00', '17:00', 'America/Chicago');
    premium.show.acceptsDayOfEntries = true;
    premium.show.earlyDiscountEndsOn = '2026-12-20';
    premium.trials = [
      {
        name: 'Saturday',
        date: '2026-12-12',
        startTime: null,
        eventNumber: null,
        type: 'Scent Work',
        judges: [],
        classes: [],
      },
    ];
    expect(buildPremiumFacts(premium).entry.dayOfEntries).not.toMatch(/discount/);
    // MYK9-3098: the first trial day itself charges the day-of price, so it is no discount day.
    premium.show.earlyDiscountEndsOn = '2026-12-12';
    expect(buildPremiumFacts(premium).entry.dayOfEntries).not.toMatch(/discount/);
    premium.show.earlyDiscountEndsOn = '2026-12-11';
    expect(buildPremiumFacts(premium).entry.dayOfEntries).toMatch(/discount ends/);
  });

  it('has nothing to print without a date', () => {
    const premium = withWindow('09:00', '17:00', 'America/Chicago');
    premium.show.entryOpenDate = null;
    premium.show.entryCloseDate = null;
    expect(buildPremiumFacts(premium).entry).toEqual({
      opens: null,
      closes: null,
      dayOfEntries: null,
      drawPeriod: null,
    });
  });

  it('states the draw period of a random-draw show (MYK9-3091)', () => {
    const premium = withWindow('09:00', '17:00', 'America/Chicago');
    premium.show.entryMethod = 'random_draw';
    premium.show.drawCloseDate = null;
    expect(buildPremiumFacts(premium).entry.drawPeriod).toMatch(
      /^Entries are taken by random draw\. The draw period ends when entries close/
    );
  });
});
