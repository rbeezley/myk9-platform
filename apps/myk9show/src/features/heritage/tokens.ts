/**
 * Heritage design tokens — colors, ornaments.
 *
 * Source: docs/design_handoff_heritage/README.md §Design Tokens.
 * The premium PDF Style 8 uses the same palette via features/premium/pdf/pdfTokens.ts;
 * keep them in sync if either is changed.
 */

export const heritageColors = {
  /** Page background, card surfaces. */
  paper: '#f8f4ea',
  /** Primary text, borders, dark headings. */
  ink: '#1a1612',
  /** Accent / italic highlights / footer headers. */
  claret: '#8a1818',
  /** Secondary rules, panel borders. */
  gold: '#6e5130',
  /** Italic muted text, captions, labels. */
  quill: '#6b4f3a',
  /** Lighter gold for accents on the dark ink band — 5.2:1 on ink (AA). */
  goldOnDark: '#a3855c',
  /** Muted caption/footer text on the dark ink band — 6.1:1 on ink (AA). */
  paperMuted: '#a39383',
  /** Body copy on the dark ink band — 7.9:1 on ink (AA). */
  paperSoft: '#b8a99a',
  /** Decorative divider/border on the dark ink band (non-text). */
  inkBorder: '#3a3028',
  /** Off-page background / capacity-bar track on the paper surface. */
  paperDark: '#d9d2c2',
} as const;

export type HeritageColorToken = keyof typeof heritageColors;

/**
 * Ornament glyphs. The diamond ✦ (U+2726) is the centerpiece of horizontal rules.
 */
export const heritageOrnaments = {
  diamond: '✦',
} as const;

/**
 * Animation durations in ms. Names mirror the handoff's MICRO-ANIMATIONS table.
 * Used by `useRevealOnScroll`, the ornament rule transition, and hero fade.
 */
export const heritageDurations = {
  ornamentRuleLine: 900,
  ornamentRuleGlyphDelay: 200,
  sectionHeadReveal: 720,
  capacityBarFill: 1400,
  journeyStepStagger: 140,
  heroChildFade: 800,
  heroCornerDot: 1200,
  countdownDigit: 120,
} as const;
