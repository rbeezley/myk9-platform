/**
 * Headline design tokens: modern newspaper-front identity (MYK9-3404).
 */

export const headlineColors = {
  paper: '#f5f4ed',
  ink: '#141413',
  hair: '#d8d5c8',
  /** Terracotta for text and buttons; readable on `paper`. */
  accent: '#a4482a',
  /** The lighter terracotta, for rules and the full stop only. */
  rule: '#c96442',
  marker: '#e2dfd0',
} as const;

export const headlineTypography = {
  display: "'Inter Tight', system-ui, sans-serif",
  body: "'Inter', system-ui, sans-serif",
  mono: "'IBM Plex Mono', ui-monospace, monospace",
} as const;
