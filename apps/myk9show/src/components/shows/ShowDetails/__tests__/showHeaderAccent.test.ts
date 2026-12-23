import { describe, expect, it } from 'vitest';
import { contrastRatio, parseHex } from '@/styles/__tests__/contrast-test-utils';
import type { Show } from '@/types/show-types';
import { showHeaderAccent } from '../showHeaderAccent';

const STYLES = [
  'monogram',
  'heritage',
  'headline',
  'banner',
  'fieldGuide',
  'gazette',
  'magazine',
  'poster',
] as const;

const show = (extra: Partial<Show>) => ({ id: 's1', name: 'Classic', ...extra }) as Show;

describe('showHeaderAccent (MYK9-3365)', () => {
  it.each(STYLES)('%s keeps the name readable on its paper', style => {
    const accent = showHeaderAccent(show({ style }));

    expect(accent.style).toBe(style);
    expect(
      contrastRatio(
        parseHex(String(accent.block.color)),
        parseHex(String(accent.block.backgroundColor))
      )
    ).toBeGreaterThanOrEqual(4.5);
  });

  it("uses the club's color on Banner and stays readable when it is light", () => {
    const accent = showHeaderAccent(show({ style: 'banner', brand_color: '#f4d35e' }));

    expect(accent.block.backgroundColor).not.toBe(
      showHeaderAccent(show({ style: 'banner' })).block.backgroundColor
    );
    expect(
      contrastRatio(
        parseHex(String(accent.block.color)),
        parseHex(String(accent.block.backgroundColor))
      )
    ).toBeGreaterThanOrEqual(4.5);
  });

  it("rules the Poster header in the club's color", () => {
    const accent = showHeaderAccent(show({ style: 'poster', brand_color: '#7a1f1f' }));

    expect(accent.block.borderTop).toBe('5px solid #7a1f1f');
  });

  it('reads a show with no style as Monogram', () => {
    expect(showHeaderAccent(show({})).style).toBe('monogram');
  });
});
