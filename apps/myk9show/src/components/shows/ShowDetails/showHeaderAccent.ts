/**
 * MYK9-3365: the show's public style, carried into the entered exhibitor's header only. A rule, a
 * paper and the heading face; the tabs, buttons and page below stay the app's own. Each follows the
 * public page of the same style. Colors are set here, not from the theme, because every paper is
 * light (or, for Banner, dark) whichever theme the app is in.
 */

import type { CSSProperties } from 'react';
import { getShowStyle, type ShowStyle } from '@/features/registries';
import { deriveBannerBrandColors } from '@/features/banner/hooks/useBannerBrandColor';
import type { Show } from '@/types/show-types';

export interface ShowHeaderAccent {
  style: ShowStyle;
  /** The name and facts block. */
  block: CSSProperties;
  /** The show's name. */
  title: CSSProperties;
  /** Google Fonts `family=` value for the heading face. */
  font: string;
  /** The paper is dark, so status chips need their own light ground. */
  dark: boolean;
}

interface Accent {
  paper: string;
  ink: string;
  border: CSSProperties;
  family: string;
  font: string;
  title?: CSSProperties;
}

const HEX = /^#[0-9a-f]{6}$/i;
/** The Poster page's accent when the show has no color of its own. */
const POSTER_DEFAULT_CLUB = '#1f5c4a';

const rule = (color: string): CSSProperties => ({ borderTop: `5px solid ${color}` });

const ACCENTS: Record<Exclude<ShowStyle, 'banner' | 'poster'>, Accent> = {
  monogram: {
    paper: '#f3eee4',
    ink: '#1c1815',
    border: rule('#7d5f30'),
    family: "'Bodoni Moda', Georgia, serif",
    font: 'Bodoni+Moda:wght@600',
  },
  heritage: {
    paper: '#f8f4ea',
    ink: '#1a1612',
    border: { borderTop: '6px double #6b4f3a' },
    family: "'Cormorant Garamond', Georgia, serif",
    font: 'Cormorant+Garamond:wght@600',
  },
  headline: {
    paper: '#f5f4ed',
    ink: '#141413',
    border: rule('#c96442'),
    family: "'Inter Tight', system-ui, sans-serif",
    font: 'Inter+Tight:wght@800',
    title: { fontWeight: 800 },
  },
  fieldGuide: {
    paper: '#fbf5e6',
    ink: '#1d2a22',
    border: { borderLeft: '8px solid #23523a' },
    family: "'National Park', 'Zilla Slab', serif",
    font: 'National+Park:wght@700',
  },
  gazette: {
    paper: '#f7f1e3',
    ink: '#2a2520',
    border: { borderTop: '2px solid #2a2520', borderBottom: '2px solid #2a2520' },
    family: "'Playfair Display', Georgia, serif",
    font: 'Playfair+Display:wght@700',
  },
  magazine: {
    paper: '#f6f1e8',
    ink: '#1a1a1a',
    border: { borderBottom: '5px solid #c9a87c' },
    family: "'Cormorant Garamond', Georgia, serif",
    font: 'Cormorant+Garamond:ital,wght@1,600',
    title: { fontStyle: 'italic' },
  },
};

function accentFor(style: ShowStyle, show: Show): Accent & { dark?: boolean } {
  if (style === 'banner') {
    const club = deriveBannerBrandColors(show.brand_color);
    return {
      paper: club.flag,
      ink: club.textOnFlag,
      border: rule(club.flagBright),
      family: "'Inter Tight', system-ui, sans-serif",
      font: 'Inter+Tight:wght@800',
      title: { fontWeight: 800 },
      dark: club.textOnFlag.toLowerCase() !== '#111111',
    };
  }
  if (style === 'poster') {
    const color = show.brand_color?.trim();
    return {
      paper: '#f1e4c6',
      ink: '#1d2b3a',
      border: rule(color && HEX.test(color) ? color : POSTER_DEFAULT_CLUB),
      family: "'Alfa Slab One', Georgia, serif",
      font: 'Alfa+Slab+One',
      title: { fontWeight: 400 },
    };
  }
  return ACCENTS[style];
}

export function showHeaderAccent(show: Show): ShowHeaderAccent {
  const style = getShowStyle(show);
  const accent = accentFor(style, show);
  return {
    style,
    block: { backgroundColor: accent.paper, color: accent.ink, ...accent.border },
    title: { fontFamily: accent.family, ...accent.title },
    font: accent.font,
    dark: accent.dark ?? false,
  };
}

/** One stylesheet per face, added once. Offline, the fallback serif or sans stands in. */
export function loadShowHeaderFont(font: string): void {
  const id = `show-header-font-${font}`;
  if (document.getElementById(id)) return;
  const link = document.createElement('link');
  link.id = id;
  link.rel = 'stylesheet';
  link.href = `https://fonts.googleapis.com/css2?family=${font}&display=swap`;
  document.head.appendChild(link);
}
