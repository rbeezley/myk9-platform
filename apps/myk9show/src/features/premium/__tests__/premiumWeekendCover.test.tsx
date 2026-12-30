// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import type { GeneratedPremium, PremiumStyle } from '@/types/premium-types';
import { threeDayPremium } from './fixtures/threeDayPremium';
import { renderPremiumPages, type PdfPage } from './fixtures/renderRealPdf';

vi.unmock('@react-pdf/renderer');

// MYK9-3809: a two-day date ("9 & 10") wrapped in the Field Guide cover's date box, and a fifth
// element then pushed the cover onto a second, blank page.
const STYLES: PremiumStyle[] = [
  'monogram',
  'banner',
  'headline',
  'magazine',
  'poster',
  'gazette',
  'fieldGuide',
  'heritage',
];
const DATES = [
  { start: '2027-02-09', end: '2027-02-10', days: '9 & 10' },
  { start: '2027-03-20', end: '2027-03-21', days: '20 & 21' },
];
const FIVE = ['Container', 'Interior', 'Exterior', 'Buried', 'Handler Discrimination'];

/** A weekend trial: two days, one trial each, the given elements and optionally Detective. */
function weekendPremium(
  style: PremiumStyle,
  dates: (typeof DATES)[number],
  detective: boolean
): GeneratedPremium {
  const premium = threeDayPremium(style, 'AKC');
  premium.show.startDate = dates.start;
  premium.show.endDate = dates.end;
  premium.trials = premium.trials.slice(0, 2).map((trial, i) => {
    const classes = FIVE.flatMap(element =>
      ['Novice', 'Advanced', 'Excellent', 'Master'].map(level => ({
        element,
        level,
        section: null,
      }))
    );
    return {
      ...trial,
      date: i === 0 ? dates.start : dates.end,
      judges: trial.judges.map(judge => ({ ...judge, classes: [] })),
      classes: detective
        ? [...classes, { element: '', level: '', section: null, name: 'Detective' }]
        : classes,
    };
  });
  return premium;
}

const textOf = (page: PdfPage) => page.words.map(word => word.str).join(' ');

describe.each(STYLES)('two-day, five-element premium, style %s (MYK9-3809)', style => {
  describe.each(DATES)('days $days', dates => {
    it.each([false, true])(
      'has no blank page (Detective: %s)',
      async detective => {
        const premium = weekendPremium(style, dates, detective);
        const pages = await renderPremiumPages(premium);
        // A page holding only its footer (and, on the field guide, its band) has no content.
        const blank = pages.flatMap((page, i) => {
          const body = page.words.filter(word => word.top < page.height - 70);
          return body.length === 0 ? [i + 1] : [];
        });
        expect(blank).toEqual([]);
        if (style === 'fieldGuide') {
          expect(pages[0]!.words.map(word => word.str.trim())).toContain(dates.days);
          expect(textOf(pages[0]!)).toContain('Handler Discrimination');
          if (detective) expect(textOf(pages[0]!)).toContain('Detective');
        }
      },
      60_000
    );
  });
});
