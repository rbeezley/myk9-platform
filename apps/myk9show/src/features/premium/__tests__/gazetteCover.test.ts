// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { threeDayPremium } from './fixtures/threeDayPremium';
import { renderPremiumPages, type PdfPage } from './fixtures/renderRealPdf';

vi.unmock('@react-pdf/renderer');

// MYK9-3402: the Gazette front page is one page. When it overflows, the rest spills onto a second
// page ahead of the entry information, which only a real render shows.
const text = (page: PdfPage) => page.words.map(word => word.str).join(' ');

const PIXEL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

async function expectOnePageCover(premium: ReturnType<typeof threeDayPremium>, inkSaver = false) {
  const pages = await renderPremiumPages(premium, inkSaver);
  expect(text(pages[0]!)).toContain('Official Premium List');
  expect(text(pages[0]!)).toContain('Enter online at myk9show.com');
  expect(text(pages[1]!)).toContain('Entry Information');
  return pages;
}

describe('Gazette premium cover (MYK9-3402)', () => {
  it('fits one page', async () => {
    const pages = await expectOnePageCover(threeDayPremium('gazette', 'AKC'));
    expect(text(pages[0]!)).toContain('Trials and judges');
  }, 60_000);

  it('fits one page with cover art, and with it left out of the ink-saver copy', async () => {
    const premium = threeDayPremium('gazette', 'AKC');
    premium.supplemental.coverImageUrl = PIXEL;
    await expectOnePageCover(premium);
    await expectOnePageCover(premium, true);
  }, 60_000);

  it('names every judge on one page when there are too many trials to list', async () => {
    const premium = threeDayPremium('gazette', 'AKC');
    const base = premium.trials[0]!;
    premium.trials = Array.from({ length: 10 }, (_, i) => ({
      ...base,
      trialNumber: i + 1,
      name: `Trial number ${i + 1}`,
    }));
    const judges = premium.trials.flatMap(trial => trial.judges.map(judge => judge.name));
    const pages = await expectOnePageCover(premium);
    for (const judge of new Set(judges)) {
      expect(text(pages[0]!)).toContain(judge);
    }
  }, 60_000);

  it('still fits one page with very long show, club and venue names', async () => {
    const premium = threeDayPremium('gazette', 'AKC');
    premium.show.name =
      'The Greater Northeastern Oklahoma and Southeastern Kansas Spring Invitational Scent Work Trial Weekend Extravaganza';
    premium.club.name =
      'The Sporting and Working Dog Training Association of Greater Metropolitan Springfield';
    premium.show.venue =
      'The Very Long Named Riverbend Regional Exhibition, Agricultural and Conference Center Hall B';
    await expectOnePageCover(premium);
  }, 60_000);
});
