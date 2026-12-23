import { Image, Page, Text, View } from '@react-pdf/renderer';
import type { GeneratedPremium } from '../../../../types/premium-types';
import { PdfFooter } from '../PdfFooter';
import type { CoverContext } from './coverContext';
import {
  coverDateBlock,
  coverFactRows,
  coverLogo,
  coverTitleSize,
  trialCountLabel,
} from './coverFacts';
import { getRegistrySportName } from '@/features/registries';

const PANEL = '#ece3c8';
const GOLD = '#9a7b45';

// ─── Editorial (Magazine) ────────────────────────────────────────────────────
//
// MYK9-3369: the public Magazine page's masthead over the cover photo (or a large date block),
// the title, and ruled rows of facts.
export function renderEditorialCover(ctx: CoverContext) {
  const { t, data, facts, dateRange, org, venue } = ctx;
  const fallback = composeTagline(dateRange, venue);
  const welcome = pickWelcome(readWelcome(data), fallback);
  const coverImageUrl = data.supplemental.coverImageUrl?.trim() || null;
  const sport = getRegistrySportName(org);
  const gold = ctx.inkSaver ? t.secondaryColor : GOLD;
  const panel = ctx.inkSaver ? '#ffffff' : PANEL;
  const logo = coverLogo(ctx);
  const count = trialCountLabel(ctx);
  const date = coverDateBlock(data.show.startDate, data.show.endDate);

  return (
    <Page
      size="LETTER"
      style={{ backgroundColor: t.surfaceColor, padding: 0, fontFamily: t.bodyFont }}
    >
      <PdfFooter style={data.style} color={t.secondaryColor} />
      <View
        style={{
          backgroundColor: t.accentColor,
          borderBottomWidth: 3,
          borderBottomColor: gold,
          paddingHorizontal: 36,
          paddingVertical: 20,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
        }}
      >
        {logo && <Image src={logo} style={{ width: 40, height: 40 }} />}
        <Text
          style={{
            flex: 1,
            fontFamily: t.displayFont,
            fontSize: 24,
            textAlign: 'center',
            color: t.surfaceColor,
          }}
        >
          {facts.club}
        </Text>
      </View>

      <View style={{ flex: 1, paddingHorizontal: 40, paddingTop: 18, paddingBottom: 40 }}>
        <View
          style={{
            height: 240,
            borderWidth: 1,
            borderColor: gold,
            backgroundColor: panel,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {coverImageUrl ? (
            <Image
              src={coverImageUrl}
              style={{ height: '100%', width: '100%', objectFit: 'cover' }}
            />
          ) : date ? (
            <View style={{ alignItems: 'center' }}>
              <Text
                style={{
                  fontFamily: t.displayFont,
                  fontStyle: 'italic',
                  fontSize: 72,
                  lineHeight: 1.1,
                  color: t.accentColor,
                }}
              >
                {date.days}
              </Text>
              <Text
                style={{
                  fontFamily: t.displayFont,
                  fontSize: 18,
                  color: t.accentColor,
                  borderTopWidth: 1,
                  borderTopColor: t.accentColor,
                  paddingTop: 6,
                  paddingHorizontal: 18,
                }}
              >
                {date.month} {date.year}
              </Text>
            </View>
          ) : (
            <Text
              style={{
                fontFamily: t.displayFont,
                fontSize: 30,
                color: t.accentColor,
                textAlign: 'center',
                paddingHorizontal: 30,
              }}
            >
              {dateRange}
            </Text>
          )}
        </View>

        <Text style={{ fontSize: 9, fontWeight: 700, color: t.secondaryColor, marginTop: 18 }}>
          {org} {sport} · Official Premium List
        </Text>
        <Text
          style={{
            fontFamily: t.displayFont,
            fontSize: coverTitleSize(facts.showName, 36, 520),
            lineHeight: 1.1,
            color: t.accentColor,
            marginTop: 6,
            marginBottom: 12,
          }}
        >
          {facts.showName}
        </Text>
        {/* The welcome adds to the facts below, never replaces the venue (MYK9-2245). */}
        {welcome !== fallback && (
          <Text
            style={{
              fontFamily: t.displayFont,
              fontStyle: 'italic',
              fontSize: 12,
              lineHeight: 1.4,
              marginBottom: 10,
            }}
          >
            {welcome}
          </Text>
        )}
        <View style={{ borderTopWidth: 0.75, borderTopColor: gold }}>
          {coverFactRows(ctx).map(row => (
            <View
              key={row.label}
              style={{
                flexDirection: 'row',
                borderBottomWidth: 0.75,
                borderBottomColor: gold,
                paddingVertical: 6,
                gap: 8,
              }}
            >
              <Text
                style={{
                  fontFamily: t.displayFont,
                  fontStyle: 'italic',
                  fontSize: 12,
                  width: 56,
                  color: t.secondaryColor,
                }}
              >
                {row.label}
              </Text>
              <Text style={{ flex: 1, fontSize: 11, fontWeight: 700 }}>{row.value}</Text>
            </View>
          ))}
        </View>
        <View style={{ flexGrow: 1 }} />
        {count !== '' && (
          <Text
            style={{
              fontFamily: t.displayFont,
              fontSize: 11,
              textAlign: 'center',
              color: t.accentColor,
              borderTopWidth: 0.75,
              borderTopColor: gold,
              paddingTop: 8,
            }}
          >
            {count}
          </Text>
        )}
      </View>
    </Page>
  );
}

// Optional narrative field. The base GeneratedPremium type doesn't yet declare
// a welcome-from-chair string, but readers may pass one through richer fixture
// data. Read defensively so the cover gracefully ignores it when absent.
function readWelcome(data: GeneratedPremium): string | null {
  const candidate = (data as { welcomeFromChair?: unknown }).welcomeFromChair;
  if (typeof candidate !== 'string') return null;
  const trimmed = candidate.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function composeTagline(dateRange: string, venue: string): string {
  return venue ? `${dateRange} · ${venue}` : dateRange;
}

// Threshold below which a welcome string is considered too thin to act as a
// tagline ("Welcome." → fallback to date+venue). Trimmed length, not raw.
const MIN_TAGLINE_LENGTH = 20;

/**
 * Pick the cover tagline. Prefers the welcome-from-chair narrative (truncated
 * to a single sentence-ish snippet) when it has enough substance; otherwise
 * falls back to the date+venue composition.
 *
 * Exported for tests; not part of the public component API.
 */
export function pickWelcome(welcome: string | null | undefined, fallback: string): string {
  const trimmed = welcome?.trim();
  if (!trimmed || trimmed.length < MIN_TAGLINE_LENGTH) return fallback;
  return firstSentence(trimmed);
}

/**
 * Length-capped truncator that prefers a sentence terminator (`.`, `!`, `?`)
 * followed by whitespace + a capital letter — which sidesteps abbreviation
 * traps like "Dr. Smith…" returning just "Dr.". Falls back to the last word
 * boundary before 180 chars with an ellipsis when no clean break exists.
 *
 * Exported for tests; not part of the public component API.
 */
export function firstSentence(s: string): string {
  const trimmed = s.trim();
  if (trimmed.length <= 200) return trimmed;
  // Prefer cutting on a sentence terminator: . ! ? followed by space + capital,
  // but only if it sits in a reasonable window (60–180 chars).
  const match = trimmed.slice(60, 200).match(/[.!?]\s+[A-Z]/);
  if (match && match.index !== undefined) {
    const cut = 60 + match.index + 1; // include the terminator
    return trimmed.slice(0, cut);
  }
  // No clean break — hard cap with ellipsis at the last word boundary before 180.
  const fallback = trimmed.slice(0, 180);
  const lastSpace = fallback.lastIndexOf(' ');
  return (lastSpace > 60 ? fallback.slice(0, lastSpace) : fallback) + '…';
}
