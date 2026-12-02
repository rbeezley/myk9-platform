import { describe, expect, it } from 'vitest';
import type { GeneratedPremium } from '@/types/premium-types';
import { premiumFactsFingerprint } from '../premiumFactsFingerprint';
import { generatedPremium } from './fixtures/generatedPremium';

function withTrial(): GeneratedPremium {
  const premium = generatedPremium();
  premium.trials = [
    {
      name: 'Saturday',
      date: '2026-05-01',
      startTime: null,
      eventNumber: null,
      type: 'Scent Work',
      judges: [{ name: 'Jane Smith', residence: 'Springfield, IL', classes: [] }],
      classes: [{ element: 'Interior', level: 'Advanced', section: null }],
    },
  ];
  return premium;
}

async function changes(edit: (premium: GeneratedPremium) => void): Promise<boolean> {
  const before = withTrial();
  const after = withTrial();
  edit(after);
  return (await premiumFactsFingerprint(before)) !== (await premiumFactsFingerprint(after));
}

describe('premiumFactsFingerprint (MYK9-2645)', () => {
  it('is a stable SHA-256 hex digest of the same premium', async () => {
    const first = await premiumFactsFingerprint(withTrial());
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(await premiumFactsFingerprint(withTrial())).toBe(first);
  });

  const printed: Array<[string, (premium: GeneratedPremium) => void]> = [
    ['a fee', (p: GeneratedPremium) => void (p.show.preEntryFee = 40)],
    ['the day-of fee', (p: GeneratedPremium) => void (p.show.dayOfFee = 45)],
    ['the show dates', (p: GeneratedPremium) => void (p.show.endDate = '2026-05-03')],
    ['the venue', (p: GeneratedPremium) => void (p.show.venue = 'Tulsa Expo')],
    ['the entry close date', (p: GeneratedPremium) => void (p.show.entryCloseDate = '2026-04-20')],
    ['payment methods', (p: GeneratedPremium) => void (p.show.acceptChecks = true)],
    [
      'the secretary mailing address',
      (p: GeneratedPremium) => void (p.secretary.mailingAddress = 'PO Box 9'),
    ],
    [
      'the chair',
      (p: GeneratedPremium) =>
        void (p.officials.chairman = { name: 'Bob Jones', email: null, phone: null }),
    ],
    [
      'a class',
      (p: GeneratedPremium) =>
        void p.trials[0]?.classes.push({ element: 'Vehicle', level: 'Novice', section: null }),
    ],
    ['a judge', (p: GeneratedPremium) => void (p.trials[0]!.judges[0]!.name = 'Pat Lee')],
    [
      'the club officers',
      (p: GeneratedPremium) => void (p.officers = [{ position: 'president', name: 'Sam' }]),
    ],
    [
      'the hospitality notes',
      (p: GeneratedPremium) => void (p.supplemental.hospitalityNotes = 'Lunch served.'),
    ],
  ];
  for (const [label, edit] of printed) {
    it(`changes when ${label} changes`, async () => {
      expect(await changes(edit)).toBe(true);
    });
  }

  const notPrinted: Array<[string, (premium: GeneratedPremium) => void]> = [
    [
      'the show hours narrative',
      (p: GeneratedPremium) => void (p.narratives.showHours = 'Edited.'),
    ],
    [
      'the trial information narrative',
      (p: GeneratedPremium) => void (p.narratives.trialInformation = 'Edited.'),
    ],
    ['the style', (p: GeneratedPremium) => void (p.style = 'banner')],
    [
      'the cover image',
      (p: GeneratedPremium) => void (p.supplemental.coverImageUrl = 'data:image/png;base64,AAAA'),
    ],
  ];
  for (const [label, edit] of notPrinted) {
    it(`does not change when ${label} changes (not a printed fact)`, async () => {
      expect(await changes(edit)).toBe(false);
    });
  }

  describe('determinism across two reads of an unchanged show', () => {
    it('ignores a read time carried on the premium', async () => {
      const first = withTrial();
      const second = { ...withTrial(), generatedAt: '2026-11-30T03:00:00.000Z' };
      expect(await premiumFactsFingerprint(second)).toBe(await premiumFactsFingerprint(first));
    });

    function busyPremium(): GeneratedPremium {
      const premium = withTrial();
      const trial = premium.trials[0]!;
      trial.classes = [
        { element: 'Interior', level: 'Advanced', section: null },
        { element: 'Container', level: 'Novice', section: 'A' },
        { element: 'Container', level: 'Novice', section: 'A', entryFee: 10 },
        { element: 'Vehicle', level: 'Master', section: null, allowWaitlist: true },
      ];
      trial.judges = [
        { name: 'Jane Smith', residence: 'Springfield, IL', classes: ['Interior Advanced'] },
        {
          name: 'Pat Lee',
          residence: 'Tulsa, OK',
          classes: ['Container Novice A', 'Interior Advanced'],
        },
      ];
      premium.supplemental.accommodations = [
        { name: 'Inn A', address: '1 Main', phone: '9185550001' },
        { name: 'Inn B', address: '2 Main', phone: '9185550002' },
      ];
      return premium;
    }

    it('is the same when classes, tied classes, judges and accommodations arrive in another order', async () => {
      const shuffled = busyPremium();
      const trial = shuffled.trials[0]!;
      trial.classes.reverse();
      trial.judges.reverse();
      trial.judges.forEach(judge => judge.classes?.reverse());
      shuffled.supplemental.accommodations.reverse();
      expect(await premiumFactsFingerprint(shuffled)).toBe(
        await premiumFactsFingerprint(busyPremium())
      );
    });

    it('still changes when the order of a list that carries its own order changes', async () => {
      const base = busyPremium();
      base.committee = ['Ann', 'Bo'];
      const reordered = busyPremium();
      reordered.committee = ['Bo', 'Ann'];
      expect(await premiumFactsFingerprint(reordered)).not.toBe(
        await premiumFactsFingerprint(base)
      );
    });
  });
});

describe('premiumFactsFingerprint: entry window times and zone (MYK9-2678)', () => {
  const published = (): GeneratedPremium => {
    const premium = withTrial();
    premium.show.entryOpenDate = '2026-04-01';
    premium.show.entryCloseDate = '2026-05-15';
    return premium;
  };

  it('differs from the fingerprint of a premium published before the times existed', async () => {
    const before = published();
    const after = published();
    after.show.entryOpenTime = '00:00:00';
    after.show.entryCloseTime = '23:59:00';
    after.show.entryWindowTimeZone = 'America/New_York';
    expect(await premiumFactsFingerprint(before)).not.toBe(await premiumFactsFingerprint(after));
  });

  it('differs between a summer Phoenix deadline and a Denver one', async () => {
    const summer = (zone: string) => {
      const premium = published();
      premium.show.entryCloseDate = '2026-07-10';
      premium.show.entryCloseTime = '17:00:00';
      premium.show.entryWindowTimeZone = zone;
      return premium;
    };
    expect(await premiumFactsFingerprint(summer('America/Denver'))).not.toBe(
      await premiumFactsFingerprint(summer('America/Phoenix'))
    );
  });

  it.each([
    ['the opening time', (p: GeneratedPremium) => void (p.show.entryOpenTime = '08:00:00')],
    ['the closing time', (p: GeneratedPremium) => void (p.show.entryCloseTime = '17:00:00')],
    ['the zone', (p: GeneratedPremium) => void (p.show.entryWindowTimeZone = 'America/Chicago')],
  ])('changes with %s', async (_label, edit) => {
    const base = published();
    base.show.entryOpenTime = '00:00:00';
    base.show.entryCloseTime = '23:59:00';
    base.show.entryWindowTimeZone = 'America/New_York';
    const next = structuredClone(base);
    edit(next);
    expect(await premiumFactsFingerprint(base)).not.toBe(await premiumFactsFingerprint(next));
  });
});
