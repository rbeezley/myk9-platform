// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { threeDayPremium } from './fixtures/threeDayPremium';
import { renderPremiumPages, type PdfPage } from './fixtures/renderRealPdf';

vi.unmock('@react-pdf/renderer');

// MYK9-3404: the Headline cover is one page. When it overflows, the rest spills onto a second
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

describe('Headline premium cover (MYK9-3404)', () => {
  it('fits one page', async () => {
    const pages = await expectOnePageCover(threeDayPremium('headline', 'AKC'));
    expect(text(pages[0]!)).toContain('Trials and judges');
  }, 60_000);

  it('prints cover art on one page, and leaves it out of the ink-saver copy', async () => {
    const factsTop = (pages: PdfPage[]) =>
      pages[0]!.words.find(word => word.str.includes('Trial dates'))!.top;
    const plain = await expectOnePageCover(threeDayPremium('headline', 'AKC'));
    const premium = threeDayPremium('headline', 'AKC');
    premium.supplemental.coverImageUrl = PIXEL;
    // The art sits above the facts, so it is what pushes them down the page.
    expect(factsTop(await expectOnePageCover(premium))).toBeGreaterThan(factsTop(plain) + 60);
    expect(factsTop(await expectOnePageCover(premium, true))).toBe(factsTop(plain));
  }, 90_000);

  it('ranks the level range and names classes that have no element', async () => {
    const premium = threeDayPremium('headline', 'AKC');
    premium.trials = premium.trials.map(trial => ({
      ...trial,
      classes: [...trial.classes].reverse(),
    }));
    const cover = text((await expectOnePageCover(premium))[0]!);
    expect(cover).toContain('Novice to Master');
    expect(cover).toContain('Detective');
  }, 60_000);

  it.each([
    ['AKC', ['Master', 'Novice A', 'Excellent', 'Novice B'], 'Novice A to Master'],
    ['ASCA', ['Excellent', 'Open', 'Novice'], 'Novice to Excellent'],
  ] as const)(
    'ranks %s levels on its own ladder',
    async (org, levels, range) => {
      const premium = threeDayPremium('headline', org);
      premium.trials = premium.trials.map(trial => ({
        ...trial,
        classes: levels.map(level => ({ element: 'Container', level, section: null })),
      }));
      expect(text((await expectOnePageCover(premium))[0]!)).toContain(range);
    },
    60_000
  );

  it('names every judge on one page when there are too many trials to list', async () => {
    const premium = threeDayPremium('headline', 'AKC');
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
    const premium = threeDayPremium('headline', 'AKC');
    premium.show.name =
      'The Greater Northeastern Oklahoma and Southeastern Kansas Spring Invitational Scent Work Trial Weekend Extravaganza';
    premium.club.name =
      'The Sporting and Working Dog Training Association of Greater Metropolitan Springfield';
    premium.show.venue =
      'The Very Long Named Riverbend Regional Exhibition, Agricultural and Conference Center Hall B';
    await expectOnePageCover(premium);
  }, 60_000);
});
