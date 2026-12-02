import { describe, it, expect } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { AKCPremiumTemplate } from '../pdf/AKCPremiumTemplate';
import { AtAGlancePanel } from '../pdf/AtAGlancePanel';
import { resolveTokens } from '../pdf/pdfStyles';
import { parseGeneratedPremium } from '../premiumPublishSchema';

/**
 * MYK9-2678: the shape `generate-premium` returns for a show that closes at 5:00 PM Central.
 * It goes through the publish schema (which strips undeclared fields) before it is rendered, so
 * dropping a time or the zone from the schema fails here.
 */
function rawGeneratePremiumResponse(
  style: 'poster' | 'magazine',
  dates = { open: '2026-04-01', close: '2026-05-15' }
) {
  return {
    org: 'AKC',
    style,
    templateId: null,
    show: {
      name: 'Prairie Scent Trial',
      startDate: '2026-06-01',
      endDate: '2026-06-02',
      venue: '123 Main St, Tulsa, OK 74101',
      entryOpenDate: dates.open,
      entryCloseDate: dates.close,
      entryOpenTime: '08:00:00',
      entryCloseTime: '17:00:00',
      entryWindowTimeZone: 'America/Chicago',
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
        eventNumber: 'AKC-2026-001',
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

const CLOSING = 'Friday, May 15, 2026, 5:00 PM Central';

// generate-premium passes shows.entry_open_date / entry_close_date through as timestamps at
// midnight UTC. These must print April 1 and May 15 even in a western process zone.
const TIMESTAMP_SHAPES = [
  { open: '2026-04-01T00:00:00+00:00', close: '2026-05-15T00:00:00+00:00' },
  { open: '2026-04-01T00:00:00Z', close: '2026-05-15T00:00:00Z' },
];

describe('generate-premium response to printed closing time (MYK9-2678)', () => {
  it('keeps both times and the zone through the publish schema', () => {
    const { show } = parseGeneratedPremium(rawGeneratePremiumResponse('poster'));
    expect(show.entryOpenTime).toBe('08:00:00');
    expect(show.entryCloseTime).toBe('17:00:00');
    expect(show.entryWindowTimeZone).toBe('America/Chicago');
  });

  it('prints the closing time and zone in the Poster cover closing block', () => {
    const premium = parseGeneratedPremium(rawGeneratePremiumResponse('poster'));
    render(<AKCPremiumTemplate premium={premium} inkSaver={false} />);
    const closingBlocks = screen
      .getAllByText('Entries Close')
      .map(label => label.parentElement?.textContent ?? '');
    expect(closingBlocks).toContain(`Entries Close${CLOSING}`);
  });

  it('prints the closing time and zone in the At a Glance panel', () => {
    const premium = parseGeneratedPremium(rawGeneratePremiumResponse('magazine'));
    render(<AtAGlancePanel data={premium} tokens={resolveTokens('magazine')} />);
    const row = screen.getByText('Entries Close').parentElement;
    expect(row?.textContent).toContain(CLOSING);
  });

  it.each(TIMESTAMP_SHAPES)('prints the stored day, not the evening before, for $open', dates => {
    const premium = parseGeneratedPremium(rawGeneratePremiumResponse('magazine', dates));
    render(<AtAGlancePanel data={premium} tokens={resolveTokens('magazine')} />);
    const closes = screen.getByText('Entries Close').parentElement;
    expect(closes?.textContent).toContain(CLOSING);
  });
});
