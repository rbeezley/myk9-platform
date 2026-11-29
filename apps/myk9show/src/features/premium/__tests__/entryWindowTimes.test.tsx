import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { AKCPremiumTemplate } from '../pdf/AKCPremiumTemplate';
import { UKCPremiumTemplate } from '../pdf/UKCPremiumTemplate';
import { ASCAPremiumTemplate } from '../pdf/ASCAPremiumTemplate';
import { STYLE_TOKENS } from '../pdf/pdfStyles';
import type { GeneratedPremium, PremiumStyle } from '../../../types/premium-types';

type Org = 'AKC' | 'UKC' | 'ASCA';

const ALL_STYLES = Object.keys(STYLE_TOKENS) as PremiumStyle[];
const ORGS: Org[] = ['AKC', 'UKC', 'ASCA'];
// The database stores entry dates as timestamptz at midnight UTC.
const DB_SHAPES = [
  { open: '2026-04-01T00:00:00+00:00', close: '2026-05-15T00:00:00+00:00' },
  { open: '2026-04-01T00:00:00Z', close: '2026-05-15T00:00:00Z' },
];

function makePremium(org: Org, style: PremiumStyle, open: string, close: string): GeneratedPremium {
  return {
    org,
    style,
    templateId: null,
    show: {
      name: 'Spring Scent Trial',
      startDate: '2026-06-01',
      endDate: '2026-06-02',
      venue: '123 Main St, Tulsa, OK 74101',
      entryOpenDate: open,
      entryCloseDate: close,
      preEntryFee: 20,
      dayOfFee: 25,
      acceptChecks: true,
      acceptCash: false,
    },
    club: { name: 'Test Club', logoUrl: null },
    secretary: { name: 'Jane Smith', email: null, phone: null, mailingAddress: null },
    officials: { chairman: null },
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
    ],
    supplemental: {
      vetClinic: null,
      accommodations: [],
      coverImageUrl: null,
      hospitalityNotes: null,
      awardsDescription: null,
      additionalNotes: null,
    },
    narratives: { showHours: 'Doors at 8.', trialInformation: 'Novice.' },
  };
}

const cases = ALL_STYLES.flatMap(style =>
  ORGS.flatMap(org => DB_SHAPES.map(shape => [style, org, shape] as const))
);

describe('Entry window times with database-shaped timestamps (MYK9-2611)', () => {
  it.each(cases)('style=%s org=%s prints one closing time', (style, org, shape) => {
    const Template = {
      AKC: AKCPremiumTemplate,
      UKC: UKCPremiumTemplate,
      ASCA: ASCAPremiumTemplate,
    }[org];
    const view = render(
      <Template premium={makePremium(org, style, shape.open, shape.close)} inkSaver={false} />
    );
    const text = view.getByTestId('pdf-document').textContent?.replace(/\s+/g, '') ?? '';
    const lower = text.toLowerCase();
    // No registry prints a time derived from the stored midnight as a closing time.
    expect(lower).not.toMatch(/may15,2026,?12:00am/);
    expect(lower).not.toMatch(/closes?:?12:00am/);
    const closingTimes = new Set(
      [...lower.matchAll(/may15,2026,?(\d{1,2}:\d{2}[ap]m)/g)].map(m => m[1])
    );
    if (org === 'AKC') {
      expect([...closingTimes]).toEqual(['11:59pm']);
      expect(lower).toMatch(/april1,2026,?12:00am/);
    } else {
      expect(closingTimes.size).toBe(0);
    }
  });
});
