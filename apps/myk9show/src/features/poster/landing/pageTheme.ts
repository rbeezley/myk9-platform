/**
 * MYK9-3366: the public Poster page's own look (Poster D). The wizard receipt and the email keep
 * `../tokens`; only the public page reads this. The club's color arrives as CSS variables set on
 * the page root.
 */

export const PAPER = '#f1e4c6';
/** The accent when neither the show nor the club has one. */
export const DEFAULT_CLUB_COLOR = '#1f5c4a';

const CLUB_INK = `var(--po-club-ink, ${DEFAULT_CLUB_COLOR})`;
const NAVY = '#1d2b3a';

export const pagePalette = {
  cream: PAPER,
  creamWarm: '#fbf3df',
  ink: NAVY,
  inkSoft: '#2f3d4c',
  mute: '#5c5646',
  hair: '#c9b68e',
  /** Accent on paper: the club's color. */
  red: CLUB_INK,
  olive: NAVY,
  /** Accent on the navy bands, where the club's color may not read. */
  gold: '#e3c382',
} as const;

export const POSTER_DISPLAY_FAMILY = "'Alfa Slab One', Georgia, serif";
export const POSTER_DISPLAY_TIGHT_FAMILY = "'Libre Franklin', system-ui, sans-serif";
export const POSTER_BODY_FAMILY = "'Libre Franklin', system-ui, sans-serif";
/** Labels and short lines. */
export const POSTER_MONO_FAMILY = "'Oswald', 'Arial Narrow', sans-serif";

const FONT_LINK_ID = 'poster-page-google-fonts';
const FONT_HREF =
  'https://fonts.googleapis.com/css2?family=Alfa+Slab+One&family=Oswald:wght@400;500;600&family=Libre+Franklin:ital,wght@0,400;0,600;0,700;0,800;1,400&display=swap';

export function ensurePosterPageFontsLoaded(): void {
  if (typeof document === 'undefined' || document.getElementById(FONT_LINK_ID)) return;
  const link = document.createElement('link');
  link.id = FONT_LINK_ID;
  link.rel = 'stylesheet';
  link.href = FONT_HREF;
  document.head.appendChild(link);
}
