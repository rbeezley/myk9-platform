/**
 * Gazette design tokens: the newspaper palette and type stack. A show's accent color and club
 * logo are applied on top of these.
 */

export const gazetteColors = {
  /** Warm ivory page background. Pairs with the 0.018-opacity 45° letterpress texture. */
  paper: '#f7f1e3',
  /** Inset / footer surface. */
  paperWarm: '#ede5d2',
  /** Body type, rules, masthead: the darkest ink. */
  ink: '#2a2520',
  /** Body copy. One step lighter than ink so paragraphs read warm rather than stark. */
  soft: '#3d352c',
  /** Captions. */
  mute: '#7a6e58',
  /** Accent: italic emphasis, labels, classified tags. */
  brown: '#6b4f3a',
  /** Internal hairlines, dotted rules. */
  hair: '#b8a98a',
  /** Final-ad band background. */
  deep: '#1a1611',
} as const;

export type GazetteColorToken = keyof typeof gazetteColors;

export const gazetteTypography = {
  display: "'Playfair Display', Georgia, serif",
  body: "'Source Serif 4', Georgia, serif",
} as const;
