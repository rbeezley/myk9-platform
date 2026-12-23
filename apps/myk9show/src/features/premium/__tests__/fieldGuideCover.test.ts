// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { threeDayPremium } from './fixtures/threeDayPremium';
import { renderPremiumPages, type PdfPage } from './fixtures/renderRealPdf';

vi.unmock('@react-pdf/renderer');

// MYK9-3399: with no logo the cover draws the park emblem, whose name is set one letter at a
// time. The ink-saving version must drop it.
const singleLetters = (page: PdfPage) =>
  page.words.filter(word => /^[A-Z]$/.test(word.str.trim())).length;

describe('Field Guide premium cover (MYK9-3399)', () => {
  it('draws the emblem in colour and leaves it out when saving ink', async () => {
    const premium = threeDayPremium('fieldGuide', 'AKC');
    premium.club.logoUrl = null;
    premium.club.name = 'Prairie Hills Kennel Club';
    const colour = await renderPremiumPages(premium);
    const ink = await renderPremiumPages(premium, true);
    expect(singleLetters(colour[0]!)).toBeGreaterThan(10);
    expect(singleLetters(ink[0]!)).toBe(0);
    expect(ink[0]!.words.map(word => word.str).join(' ')).toContain('Official Premium List');
  }, 60_000);
});
