import { describe, it, expect } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { AKCPremiumTemplate } from '../pdf/AKCPremiumTemplate';
import { UKCPremiumTemplate } from '../pdf/UKCPremiumTemplate';
import { ASCAPremiumTemplate } from '../pdf/ASCAPremiumTemplate';
import { STYLE_TOKENS } from '../pdf/pdfStyles';
import type { GeneratedPremium, PremiumStyle } from '../../../types/premium-types';
import {
  AKC_PREMIUM_SCOUTING_STATEMENT,
  ASCA_PREMIUM_REQUIRED_STATEMENT,
} from '@/features/registries';

type Org = 'AKC' | 'UKC' | 'ASCA';

const ALL_STYLES = Object.keys(STYLE_TOKENS) as PremiumStyle[];
const ORGS: Org[] = ['AKC', 'UKC', 'ASCA'];
const INK_SAVER_STATES: boolean[] = [true, false];

function makePremium(org: Org, style: PremiumStyle): GeneratedPremium {
  return {
    org,
    style,
    templateId: null,
    show: {
      name: 'Spring Scent Trial',
      startDate: '2026-06-01',
      endDate: '2026-06-02',
      venue: '123 Main St, Tulsa, OK 74101',
      entryOpenDate: '2026-04-01',
      entryCloseDate: '2026-05-15',
      preEntryFee: 20,
      dayOfFee: 25,
      acceptChecks: true,
      acceptCash: false,
    },
    club: { name: 'Test Club', logoUrl: null },
    secretary: {
      name: 'Jane Smith',
      email: 'jane@test.com',
      phone: '918-555-0000',
      mailingAddress: '456 Oak Ave',
    },
    officials: { chairman: { name: 'Bob Jones', email: null, phone: null } },
    trials: [
      {
        name: 'Saturday Trial 1',
        date: '2026-06-01',
        startTime: '9:00 AM',
        eventNumber: `${org}-2026-001`,
        type: 'Scent Work',
        judges: [{ name: 'Alice Judge', classes: ['Container'] }],
        classes: [{ element: 'Container', level: 'Novice', section: 'A' }],
      },
      {
        name: 'Sunday Trial 2',
        date: '2026-06-02',
        startTime: '9:00 AM',
        eventNumber: `${org}-2026-002`,
        type: 'Scent Work',
        judges: [{ name: 'Bob Judge', classes: ['Interior'] }],
        classes: [{ element: 'Interior', level: 'Novice', section: 'A' }],
      },
    ],
    supplemental: {
      vetClinic: { name: 'Animal ER', address: '789 Vet Blvd', phone: '918-999-0000' },
      accommodations: [{ name: 'La Quinta', address: '100 Hotel Rd', phone: '918-111-2222' }],
      coverImageUrl: null,
      hospitalityNotes: 'Lunch on Saturday.',
      awardsDescription: 'Ribbons 1st through 4th.',
      additionalNotes: 'Parking is free.',
    },
    narratives: {
      showHours: 'Building opens at 8:00 AM.',
      trialInformation: 'Novice title required for Advanced.',
    },
  };
}

function renderTemplate(org: Org, premium: GeneratedPremium, inkSaver: boolean) {
  const Template = { AKC: AKCPremiumTemplate, UKC: UKCPremiumTemplate, ASCA: ASCAPremiumTemplate }[
    org
  ];
  return render(<Template premium={premium} inkSaver={inkSaver} />);
}

// 3-deep parametrization: every (style × org × inkSaver) combination must
// render without throwing and produce a non-empty document tree. This is the
// regression net for any future style addition or token change.
const matrix = ALL_STYLES.flatMap(style =>
  ORGS.flatMap(org => INK_SAVER_STATES.map(inkSaver => [style, org, inkSaver] as const))
);

describe('All-styles render matrix (8 styles × 3 orgs × 2 ink-saver states)', () => {
  it.each(matrix)(
    'renders style=%s org=%s inkSaver=%s without throwing',
    (style, org, inkSaver) => {
      const premium = makePremium(org, style);
      let result: ReturnType<typeof renderTemplate> | null = null;
      expect(() => {
        result = renderTemplate(org, premium, inkSaver);
      }).not.toThrow();
      expect(result).not.toBeNull();
      const doc = result!.getByTestId('pdf-document');
      expect(doc).toBeTruthy();
      // Non-empty render: at least one PDF page must exist.
      expect(result!.getAllByTestId('pdf-page').length).toBeGreaterThan(0);
      // Show name should appear somewhere in the rendered tree. Some
      // styles (poster) split the title across multiple Text nodes for
      // typographic effect, so strip whitespace before asserting.
      expect(doc.textContent?.replace(/\s+/g, '')).toContain('SpringScentTrial');
      // MYK9-2043: the AKC scouting statement prints on AKC premiums only.
      const text = doc.textContent?.replace(/\s+/g, '');
      const scouting = AKC_PREMIUM_SCOUTING_STATEMENT.replace(/\s+/g, '');
      if (org === 'AKC') expect(text).toContain(scouting);
      else expect(text).not.toContain(scouting);
      // MYK9-2611: AKC Ch. 3 §15 asks for the club's name and each event number.
      // Every style must print them (a style may arrange the facts, not drop one).
      if (org === 'AKC') {
        const lower = text?.toLowerCase() ?? '';
        expect(lower).toContain('testclub');
        expect(lower).toContain('akc-2026-001');
        expect(lower).toContain('akc-2026-002');
      }
      // MYK9-2225: ASCA's §1.5 statements print on ASCA premiums only, in every style.
      const ascaStatement = ASCA_PREMIUM_REQUIRED_STATEMENT.text.replace(/\s+/g, '');
      if (org === 'ASCA') expect(text).toContain(ascaStatement);
      else expect(text).not.toContain(ascaStatement);
    }
  );
});

// MYK9-2644: a blank or 0 day-of fee means "no separate day-of tier", never "free", so no
// style prints a day-of fee for it ("Day-of: $0" read as "day-of entries are free").
const NO_DAY_OF_FEE_CASES = ALL_STYLES.flatMap(style =>
  ([0, null] as const).map(dayOfFee => [style, dayOfFee] as const)
);

describe('No day-of fee prints no day-of line (MYK9-2644)', () => {
  it.each(NO_DAY_OF_FEE_CASES)('style=%s dayOfFee=%s', (style, dayOfFee) => {
    const premium = makePremium('AKC', style);
    premium.show = { ...premium.show, dayOfFee };
    const text = renderTemplate('AKC', premium, false).getByTestId('pdf-document').textContent;
    expect(text?.toLowerCase()).not.toMatch(/day-of/);
    // The pre-entry fee still prints.
    expect(text).toMatch(/\$\s*20/);
  });

  it.each(ALL_STYLES)('style=%s still prints a day-of fee above 0', style => {
    const text = renderTemplate('AKC', makePremium('AKC', style), false).getByTestId(
      'pdf-document'
    ).textContent;
    expect(text).toMatch(/\$\s*25/);
  });
});

// MYK9-2678: every style prints the opening and closing day, clock time and zone, midnight
// included. A chosen 12:00 AM opening and a backfilled show (12:00 AM / 11:59 PM) both print.
const ENTRY_WINDOW_CASES: Array<{
  open: string;
  close: string;
  zone: string | null;
  opens: string;
  closes: string;
}> = [
  {
    open: '08:00:00',
    close: '17:00:00',
    zone: 'America/Chicago',
    opens: 'wednesday,april1,2026,8:00amcentral',
    closes: 'friday,may15,2026,5:00pmcentral',
  },
  {
    // A chosen 12:00 AM opening.
    open: '00:00:00',
    close: '17:00:00',
    zone: 'America/Los_Angeles',
    opens: 'wednesday,april1,2026,12:00ampacific',
    closes: 'friday,may15,2026,5:00pmpacific',
  },
  {
    // A backfilled show: 12:00 AM / 11:59 PM, no trial zone.
    open: '00:00:00',
    close: '23:59:00',
    zone: null,
    opens: 'wednesday,april1,2026,12:00ameastern',
    closes: 'friday,may15,2026,11:59pmeastern',
  },
];

// The database stores entry dates as timestamptz at midnight UTC, and generate-premium passes
// them through in these shapes; the printed day must not shift back in a western zone.
const DB_DATE_SHAPES = [
  { label: 'date', open: '2026-04-01', close: '2026-05-15' },
  { label: '+00:00', open: '2026-04-01T00:00:00+00:00', close: '2026-05-15T00:00:00+00:00' },
  { label: 'Z', open: '2026-04-01T00:00:00Z', close: '2026-05-15T00:00:00Z' },
];

const ENTRY_WINDOW_MATRIX = ALL_STYLES.flatMap(style =>
  ORGS.flatMap(org =>
    ENTRY_WINDOW_CASES.flatMap(c => DB_DATE_SHAPES.map(shape => [style, org, c, shape] as const))
  )
);

describe('Every style prints the entry window day, time and zone (MYK9-2678)', () => {
  it.each(ENTRY_WINDOW_MATRIX)('style=%s org=%s %o dates=%o', (style, org, c, shape) => {
    const premium = makePremium(org, style);
    premium.show.entryOpenDate = shape.open;
    premium.show.entryCloseDate = shape.close;
    premium.show.entryOpenTime = c.open;
    premium.show.entryCloseTime = c.close;
    premium.show.entryWindowTimeZone = c.zone;
    const text = (renderTemplate(org, premium, false).getByTestId('pdf-document').textContent ?? '')
      .replace(/\s+/g, '')
      .toLowerCase();
    expect(text).toContain(c.opens);
    expect(text).toContain(c.closes);
  });
});
