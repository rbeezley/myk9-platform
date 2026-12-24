import type { PremiumStyle } from '../../../types/premium-types';

// ─── Style tokens ────────────────────────────────────────────────────────────
//
// Each style picks its own font pair, color palette, cover signature, and
// section-divider treatment so the resulting PDFs feel like distinct
// magazines, not colorways of the same template.

export interface StyleTokens {
  // Typography
  displayFont: string;
  bodyFont: string;
  boldWeight: 700;
  // Palette
  accentColor: string;
  secondaryColor: string;
  surfaceColor: string;
  textColor: string;
  // Optional accent for styles that need a deep secondary accent (e.g.,
  // Heritage's oxblood for ornamental detail). Only set on styles that use it.
  accentDeep?: string;
  // Layout
  pagePadding: number;
  bodyFontSize: number;
  // Cover signature: drives <HeroCover> branching. The new branches
  // ('editorial' | 'poster' | 'masthead' | 'fieldindex' | 'engraved') are
  // declared now but not yet rendered — Phase 2 implements them.
  coverStyle:
    | 'centered'
    | 'topblock'
    | 'headline'
    | 'editorial'
    | 'poster'
    | 'masthead'
    | 'fieldindex'
    | 'engraved';
  // Body layout: drives template body branching. Phase 1 only emits 'standard';
  // future phases switch to the alternative layouts.
  bodyLayout: 'standard' | 'poster' | 'fieldguide';
}

// MYK9-3400: the public Monogram page's faces and colors. Also the fallback for an unknown style.
export const MONOGRAM_TOKENS: StyleTokens = {
  displayFont: 'Bodoni Moda',
  bodyFont: 'Crimson Pro',
  boldWeight: 700,
  accentColor: '#2b3a55', // Club navy
  secondaryColor: '#664a1f', // Bronze
  surfaceColor: '#f3eee4', // Ivory
  textColor: '#1c1815', // Ink
  pagePadding: 56,
  bodyFontSize: 11,
  coverStyle: 'centered',
  bodyLayout: 'standard',
};

export const STYLE_TOKENS: Record<PremiumStyle, StyleTokens> = {
  monogram: MONOGRAM_TOKENS,
  // MYK9-3403: the public Banner page's faces; the club's own color replaces the teal.
  banner: {
    displayFont: 'Inter Tight',
    bodyFont: 'Inter',
    boldWeight: 700,
    accentColor: '#0d4d4f', // Default flag
    secondaryColor: '#0d4d4f',
    surfaceColor: '#ffffff',
    textColor: '#111111',
    pagePadding: 44,
    bodyFontSize: 10,
    coverStyle: 'topblock',
    bodyLayout: 'standard',
  },
  headline: {
    // MYK9-3404: the public Headline page's faces and colors.
    displayFont: 'Inter Tight',
    bodyFont: 'Inter',
    boldWeight: 700,
    accentColor: '#141413', // Ink
    secondaryColor: '#a4482a', // Terracotta
    surfaceColor: '#f5f4ed', // Paper
    textColor: '#141413',
    pagePadding: 56,
    bodyFontSize: 10,
    coverStyle: 'headline',
    bodyLayout: 'standard',
  },
  magazine: {
    displayFont: 'Fraunces',
    bodyFont: 'Source Sans 3',
    boldWeight: 700,
    accentColor: '#17352c', // Masthead green
    secondaryColor: '#8f2c14', // Deep rust
    surfaceColor: '#f7f3e6', // Paper
    textColor: '#1d211e',
    pagePadding: 56,
    bodyFontSize: 11,
    coverStyle: 'editorial',
    bodyLayout: 'standard',
  },
  poster: {
    // MYK9-3369: the public Poster page's faces and colors. (Archivo Black, which crashes
    // @react-pdf's glyph parser, is not used.)
    displayFont: 'Alfa Slab One',
    bodyFont: 'Libre Franklin',
    boldWeight: 700,
    accentColor: '#1f5c4a', // Club green
    secondaryColor: '#1d2b3a', // Navy
    surfaceColor: '#fbf3df', // Cream
    textColor: '#1d2b3a',
    pagePadding: 56,
    bodyFontSize: 11,
    coverStyle: 'poster',
    bodyLayout: 'poster',
  },
  gazette: {
    displayFont: 'Playfair Display',
    bodyFont: 'Source Serif 4',
    boldWeight: 700,
    // MYK9-3402: ink for rules and headings, brown for labels, as the public Gazette page.
    accentColor: '#2a2520', // Newsprint ink
    secondaryColor: '#5e4330', // Sepia
    surfaceColor: '#f7f1e3', // Ivory newsprint
    textColor: '#2a2520',
    pagePadding: 56,
    bodyFontSize: 10,
    coverStyle: 'masthead',
    bodyLayout: 'standard',
  },
  fieldGuide: {
    // MYK9-3399: the public Field Guide page's faces and colors.
    displayFont: 'National Park',
    bodyFont: 'Public Sans',
    boldWeight: 700,
    accentColor: '#ad4413', // Trail rust
    secondaryColor: '#23533a', // Pine
    surfaceColor: '#fbf5e6', // Cream
    textColor: '#1d2a22',
    pagePadding: 48,
    bodyFontSize: 10,
    coverStyle: 'fieldindex',
    bodyLayout: 'fieldguide',
  },
  heritage: {
    // MYK9-3401: the public Heritage page's faces and colors.
    displayFont: 'Cormorant Garamond',
    bodyFont: 'EB Garamond',
    boldWeight: 700,
    accentColor: '#1a1612', // Ink
    secondaryColor: '#6e5130', // Old gold
    surfaceColor: '#f8f4ea', // Paper
    textColor: '#1a1612',
    accentDeep: '#8a1818', // Claret
    pagePadding: 56,
    bodyFontSize: 11,
    coverStyle: 'engraved',
    bodyLayout: 'standard',
  },
};

// Org parity matrix. Default: each style supports AKC, UKC and ASCA. Narrow
// later if a specific style needs gating to one org's conventions.
export type OrgKey = 'AKC' | 'UKC' | 'ASCA';
export const STYLE_ORG_SUPPORT: Record<PremiumStyle, OrgKey[]> = {
  monogram: ['AKC', 'UKC', 'ASCA'],
  banner: ['AKC', 'UKC', 'ASCA'],
  headline: ['AKC', 'UKC', 'ASCA'],
  magazine: ['AKC', 'UKC', 'ASCA'],
  poster: ['AKC', 'UKC', 'ASCA'],
  gazette: ['AKC', 'UKC', 'ASCA'],
  fieldGuide: ['AKC', 'UKC', 'ASCA'],
  heritage: ['AKC', 'UKC', 'ASCA'],
};

export interface ResolveTokensOptions {
  inkSaver?: boolean;
  /** The club's color as text and rules (MYK9-3403, Banner). Ink saver still wins. */
  accent?: string | undefined;
}

// High-contrast B&W palette swapped in when ink-saver is requested. Layout
// and typography stay intact — only the color triplet collapses.
export const INK_SAVER_PALETTE = {
  surfaceColor: '#ffffff',
  accentColor: '#000000',
  secondaryColor: '#1a1a1a',
} as const;

// Legacy style names from before migration 191. If the DB hasn't been migrated
// yet (or the edge function returns a stale value), map them forward so the
// renderer never receives an unknown key.
const LEGACY_STYLE_MAP: Record<string, PremiumStyle> = {
  classic: 'monogram',
  modern: 'banner',
  minimal: 'headline',
};

/**
 * Resolve final tokens for a style, optionally with an ink-saver palette.
 * Ink saver collapses the palette to black/white/near-black so home printers
 * can run a draft without burning toner. Layout/typography unchanged.
 *
 * Defensively remaps pre-migration-191 style names ('classic', 'modern',
 * 'minimal') to their canonical equivalents so the renderer never crashes
 * on a stale DB value.
 */
export function resolveTokens(style: PremiumStyle, opts?: ResolveTokensOptions): StyleTokens {
  const canonical = LEGACY_STYLE_MAP[style as string] ?? style;
  const styleTokens = STYLE_TOKENS[canonical] ?? MONOGRAM_TOKENS;
  const base = opts?.accent
    ? { ...styleTokens, accentColor: opts.accent, secondaryColor: opts.accent }
    : styleTokens;
  if (!opts?.inkSaver) return base;
  return {
    ...base,
    ...INK_SAVER_PALETTE,
    ...(base.accentDeep && { accentDeep: INK_SAVER_PALETTE.accentColor }),
  };
}

export type BuildStylesOptions = ResolveTokensOptions;
