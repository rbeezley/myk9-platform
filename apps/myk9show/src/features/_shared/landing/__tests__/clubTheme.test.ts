import { describe, expect, it } from 'vitest';
import { clubTheme, contrastRatio } from '../clubTheme';

const PAPER = '#f1e4c6';
const FALLBACK = '#1f5c4a';

describe('clubTheme', () => {
  it.each(['#1f5c4a', '#f2d94e', '#f4c2cf', '#a9d4f0', '#808080', '#ff0000', '#ffffff', '#000000'])(
    'keeps %s readable as a fill and as text on paper',
    color => {
      const { fill, onFill, ink } = clubTheme(color, FALLBACK, PAPER);
      expect(contrastRatio(fill, onFill)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(ink, PAPER)).toBeGreaterThanOrEqual(4.5);
    }
  );

  it('keeps a light color as the fill, with dark text on it', () => {
    expect(clubTheme('#f2d94e', FALLBACK, PAPER)).toMatchObject({
      fill: '#f2d94e',
      onFill: '#1d2b3a',
    });
  });

  it.each([null, undefined, '', 'teal', '#fff'])('uses the fallback for %j', color => {
    expect(clubTheme(color, FALLBACK, PAPER).fill).toBe(FALLBACK);
  });
});
