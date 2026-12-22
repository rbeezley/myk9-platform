/**
 * MYK9-3366: a club's one accent color turned into the three a public show page needs, each
 * readable. A light color keeps dark text on its fill; a mid tone that reads with neither is
 * deepened; the ink shade is darkened until it reads on the page's paper.
 */

export interface ClubTheme {
  /** Fill for blocks and buttons. */
  fill: string;
  /** Text that sits on `fill`. */
  onFill: string;
  /** The color as text or rules on the page's paper. */
  ink: string;
}

const HEX = /^#[0-9a-f]{6}$/i;
const LIGHT_TEXT = '#fff8e8';
const DARK_TEXT = '#1d2b3a';
/** WCAG AA for body text. */
const MIN_CONTRAST = 4.5;

function channels(hex: string): number[] {
  return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
}

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map(value => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string): number {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

function darken(hex: string, factor: number): string {
  return `#${channels(hex)
    .map(value =>
      Math.round(value * factor)
        .toString(16)
        .padStart(2, '0')
    )
    .join('')}`;
}

export function clubTheme(
  color: string | null | undefined,
  fallback: string,
  paper: string
): ClubTheme {
  const base = color && HEX.test(color.trim()) ? color.trim().toLowerCase() : fallback;
  let fill = base;
  let onFill =
    contrastRatio(base, LIGHT_TEXT) >= contrastRatio(base, DARK_TEXT) ? LIGHT_TEXT : DARK_TEXT;
  while (contrastRatio(fill, onFill) < MIN_CONTRAST) {
    fill = darken(fill, 0.93);
    onFill = LIGHT_TEXT;
  }
  let ink = base;
  for (let factor = 0.98; contrastRatio(ink, paper) < MIN_CONTRAST; factor -= 0.02) {
    ink = darken(base, factor);
  }
  return { fill, onFill, ink };
}
