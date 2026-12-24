import { StyleSheet } from '@react-pdf/renderer';
import type { PremiumStyle } from '../../../types/premium-types';

// Side-effect import: registers all custom font families with @react-pdf.
import './pdfFonts';

import { resolveTokens, type BuildStylesOptions } from './pdfTokens';

// Re-export the token surface so existing import sites keep working.
export type { StyleTokens, OrgKey, ResolveTokensOptions, BuildStylesOptions } from './pdfTokens';
export { STYLE_TOKENS, STYLE_ORG_SUPPORT, INK_SAVER_PALETTE, resolveTokens } from './pdfTokens';

export function buildStyles(style: PremiumStyle, opts?: BuildStylesOptions) {
  const t = resolveTokens(style, { inkSaver: opts?.inkSaver ?? false, accent: opts?.accent });
  const sheet = {
    page: {
      fontFamily: t.bodyFont,
      fontSize: t.bodyFontSize,
      padding: t.pagePadding,
      color: t.textColor,
      backgroundColor: '#ffffff',
    },

    // ─── Cover ─────────────────────────────────────────────────────────────
    coverPage: {
      fontFamily: t.bodyFont,
      fontSize: t.bodyFontSize,
      color: t.textColor,
      backgroundColor: t.surfaceColor,
      padding: 0,
    },
    coverFill: { flex: 1 },
    coverColorBand: {
      backgroundColor: t.accentColor,
      paddingHorizontal: t.pagePadding,
      paddingVertical: 56,
    },
    coverColorBandText: { color: t.surfaceColor },

    // ─── Header ────────────────────────────────────────────────────────────
    header: { alignItems: 'center', marginBottom: 16 },
    clubName: {
      fontFamily: t.bodyFont,
      fontWeight: 700,
      fontSize: 16,
      color: t.accentColor,
      textAlign: 'center',
    },
    showName: {
      fontFamily: t.bodyFont,
      fontWeight: 700,
      fontSize: 13,
      color: t.accentColor,
      textAlign: 'center',
      marginTop: 4,
    },
    subheader: { textAlign: 'center', marginTop: 2 },

    // ─── Section structure ─────────────────────────────────────────────────
    divider: {
      borderBottomWidth: 1,
      borderBottomColor: t.accentColor,
      marginVertical: 16,
    },
    sectionTitle: {
      fontFamily: t.bodyFont,
      fontWeight: 700,
      fontSize: 9,
      color: t.accentColor,
      textTransform: 'uppercase',
      letterSpacing: 2,
      marginBottom: 8,
      marginTop: 4,
    },

    // ─── Rows / labels ─────────────────────────────────────────────────────
    row: { flexDirection: 'row', marginBottom: 4 },
    label: {
      fontFamily: t.bodyFont,
      fontWeight: 700,
      width: 110,
      color: t.textColor,
    },
    value: { flex: 1 },
    body: { marginBottom: 4 },

    // ─── Pull-quote / display data ─────────────────────────────────────────
    pullQuoteRow: { flexDirection: 'row', gap: 24, marginVertical: 12 },
    pullQuoteCell: { flex: 1 },
    pullQuoteValue: {
      fontFamily: t.displayFont,
      fontSize: 28,
      color: t.accentColor,
      lineHeight: 1.1,
    },
    pullQuoteLabel: {
      fontFamily: t.bodyFont,
      fontSize: 7,
      color: t.secondaryColor,
      textTransform: 'uppercase',
      letterSpacing: 1.5,
      marginTop: 4,
    },

    // ─── Trial blocks ──────────────────────────────────────────────────────
    trialBlock: {
      marginBottom: 12,
      paddingLeft: 0,
      paddingTop: 8,
      borderTopWidth: 0.5,
      borderTopColor: t.secondaryColor,
    },
    trialTitle: {
      fontFamily: t.displayFont,
      fontSize: 14,
      color: t.accentColor,
      marginBottom: 4,
    },
    indent: { paddingLeft: 12 },
    boilerplate: { fontSize: 9, color: '#444444', marginBottom: 4 },
  } as const;
  // MYK9-3369: the Magazine inside pages sit on its paper, with serif headings over a rule.
  const magazine = style === 'magazine';
  // MYK9-3400: Monogram inside pages sit on ivory, with italic serif headings over an ink rule.
  const monogram = style === 'monogram';
  // MYK9-3401: Heritage sits on paper, with claret serif headings over a claret rule.
  const heritage = style === 'heritage';
  // Banner labels take the same color: it has no deeper accent, so this is the club's own.
  const claret = t.accentDeep ?? t.accentColor;
  // MYK9-3402: Gazette sits on newsprint, with ink headings over an ink rule and brown labels.
  const gazette = style === 'gazette';
  // MYK9-3404: Headline sits on its paper, with sans headings over an ink rule.
  const headline = style === 'headline';
  // MYK9-3403: Banner sets heavy headings in the club's color over a rule of it.
  const banner = style === 'banner';
  return StyleSheet.create({
    ...sheet,
    page: {
      ...sheet.page,
      backgroundColor:
        magazine || monogram || heritage || gazette || headline
          ? t.surfaceColor
          : sheet.page.backgroundColor,
    },
    ...(monogram || gazette || headline
      ? {
          label: { ...sheet.label, color: t.secondaryColor },
          trialTitle: { ...sheet.trialTitle, color: t.textColor },
        }
      : {}),
    ...(heritage || banner
      ? {
          label: { ...sheet.label, color: claret },
          trialTitle: { ...sheet.trialTitle, color: t.textColor },
        }
      : {}),
    sectionTitle:
      banner || gazette || headline
        ? {
            fontFamily: t.displayFont,
            fontWeight: headline ? (700 as const) : (800 as const),
            fontSize: 15,
            color: t.accentColor,
            borderBottomWidth: banner ? 1.5 : 1,
            borderBottomColor: t.accentColor,
            paddingBottom: 3,
            marginBottom: 8,
            marginTop: 4,
          }
        : heritage
          ? {
              fontFamily: t.displayFont,
              fontWeight: 700 as const,
              fontSize: 16,
              color: claret,
              borderBottomWidth: 1,
              borderBottomColor: claret,
              paddingBottom: 3,
              marginBottom: 8,
              marginTop: 4,
            }
          : monogram
            ? {
                fontFamily: t.displayFont,
                fontStyle: 'italic' as const,
                fontSize: 15,
                color: t.textColor,
                borderBottomWidth: 0.75,
                borderBottomColor: t.textColor,
                paddingBottom: 3,
                marginBottom: 8,
                marginTop: 4,
              }
            : magazine
              ? {
                  fontFamily: t.displayFont,
                  fontSize: 14,
                  color: t.accentColor,
                  borderBottomWidth: 0.75,
                  borderBottomColor: t.secondaryColor,
                  paddingBottom: 4,
                  marginBottom: 10,
                  marginTop: 4,
                }
              : sheet.sectionTitle,
    divider:
      magazine || monogram || heritage || gazette || headline || banner
        ? { marginVertical: 8 }
        : sheet.divider,
  });
}

// Shared formatting lives with the list of facts; re-exported so style files keep one import.
export { formatPremiumDate, formatPhone, buildMonogram } from '../premiumFacts';
