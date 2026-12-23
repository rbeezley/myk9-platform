// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { threeDayPremium } from './fixtures/threeDayPremium';
import { renderPremiumPages, type PdfPage } from './fixtures/renderRealPdf';

vi.unmock('@react-pdf/renderer');

// MYK9-3400: the Monogram cover is a framed single page. When it overflows, the frame spills onto
// a second, empty page, which only a real render shows.
const text = (page: PdfPage) => page.words.map(word => word.str).join(' ');

const PIXEL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

async function expectOnePageCover(premium: ReturnType<typeof threeDayPremium>) {
  const pages = await renderPremiumPages(premium);
  expect(text(pages[0]!)).toContain('Official Premium List');
  expect(text(pages[0]!)).toContain('Enter online at myk9show.com');
  expect(text(pages[1]!)).toContain('Entry Information');
  return pages;
}

describe('Monogram premium cover (MYK9-3400)', () => {
  it('fits one page with the initials where the club has no logo', async () => {
    const premium = threeDayPremium('monogram', 'AKC');
    premium.club.logoUrl = null;
    const pages = await expectOnePageCover(premium);
    expect(text(pages[0]!)).toContain('PHKC');
  }, 60_000);

  it("prints the club's logo instead of the initials", async () => {
    const premium = threeDayPremium('monogram', 'AKC');
    premium.club.logoUrl = PIXEL;
    const pages = await expectOnePageCover(premium);
    expect(text(pages[0]!)).not.toContain('PHKC');
  }, 60_000);

  it('leaves the watermark off the print-friendly cover', async () => {
    const premium = threeDayPremium('monogram', 'AKC');
    premium.club.logoUrl = null;
    const words = async (inkSaver: boolean) =>
      (await renderPremiumPages(premium, inkSaver))[0]!.words.map(word => word.str);

    expect(await words(false)).toContain('PH');
    expect(await words(true)).not.toContain('PH');
  }, 60_000);

  it('still fits one page with very long show, club and venue names', async () => {
    const premium = threeDayPremium('monogram', 'AKC');
    premium.show.name =
      'The Greater Northeastern Oklahoma and Southeastern Kansas Spring Invitational Scent Work Trial Weekend Extravaganza';
    premium.club.name =
      'The Sporting and Working Dog Training Association of Greater Metropolitan Springfield';
    premium.show.venue =
      'The Very Long Named Riverbend Regional Exhibition, Agricultural and Conference Center Hall B';
    await expectOnePageCover(premium);
  }, 60_000);
});
