import { Page, Text, View } from '@react-pdf/renderer';
import type { CoverContext } from './coverContext';
import { PdfFooter } from '../PdfFooter';

// ─── Visual layout constants ─────────────────────────────────────────────────
// Local to this cover — these are visual values only PosterCover uses.
const FULL_CIRCLE_RADIUS = 9999;
const INK_BLOT_DIAMETER = 280;
const INK_BLOT_TOP_OFFSET = 120;
const INK_BLOT_RIGHT_OFFSET = 40;
const CALL_OUT_WIDTH = 200;
const CALL_OUT_HEIGHT = 96;

// ─── Poster ──────────────────────────────────────────────────────────────────
//
// Bold, ink-hungry single-page hero. Stacked Archivo Black headline, a red
// ink-blot circle accent, a monospace meta strip, and a dark olive closing
// call-out card. The cover never wraps across pages — `wrap={false}` keeps
// the hero composition intact even when @react-pdf would otherwise split it.
export function renderPosterCover(ctx: CoverContext) {
  const { t, data, facts, dateRange, club, venue, org } = ctx;
  const headlineLines = composeHeadlineLines(facts.showName, facts.startDate);
  const headlineRest = composeHeadlineRemainder(facts.showName);
  const headlineSize = posterHeadlineFontSize(headlineLines);
  const meta = composeMetaStrip(ctx);
  const closing = composeClosing(facts.entry.closes);

  return (
    <Page size="LETTER" style={{ backgroundColor: t.surfaceColor, padding: 0 }}>
      <PdfFooter style={data.style} color={t.secondaryColor} />
      <View
        wrap={false}
        style={{
          flex: 1,
          paddingHorizontal: 56,
          paddingTop: 56,
          paddingBottom: 56,
          position: 'relative',
        }}
      >
        {/* Top eyebrow strip */}
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            marginBottom: 36,
          }}
        >
          <Text
            style={{
              fontFamily: 'IBM Plex Mono',
              fontSize: 8,
              color: t.secondaryColor,
              textTransform: 'uppercase',
              letterSpacing: 2,
            }}
          >
            {club}
          </Text>
          <Text
            style={{
              fontFamily: 'IBM Plex Mono',
              fontSize: 8,
              color: t.secondaryColor,
              textTransform: 'uppercase',
              letterSpacing: 2,
            }}
          >
            {org} · Premium List
          </Text>
        </View>

        {/* Red ink-blot accent — rendered as a circle View positioned behind
            the headline. Translates the prototype's printer's ink-bleed motif. */}
        <View
          style={{
            position: 'absolute',
            top: INK_BLOT_TOP_OFFSET,
            right: INK_BLOT_RIGHT_OFFSET,
            width: INK_BLOT_DIAMETER,
            height: INK_BLOT_DIAMETER,
            borderRadius: FULL_CIRCLE_RADIUS,
            backgroundColor: t.accentColor,
            opacity: 0.92,
          }}
        />

        {/* Stacked Archivo Black headline */}
        <View style={{ marginTop: 24 }}>
          {headlineLines.map((line, i) => (
            <Text
              key={i}
              style={{
                fontFamily: t.displayFont,
                fontWeight: 700,
                fontSize: headlineSize,
                lineHeight: 0.95,
                letterSpacing: -3,
                color: line.accent ? t.accentColor : t.secondaryColor,
                textTransform: 'uppercase',
              }}
            >
              {line.text}
            </Text>
          ))}
          {/* The stack holds the first three words; the rest of the name prints in full below it. */}
          {headlineRest ? (
            <Text
              style={{
                fontFamily: t.displayFont,
                fontWeight: 700,
                fontSize: 20,
                lineHeight: 1.2,
                letterSpacing: 1,
                marginTop: 14,
                color: t.secondaryColor,
                textTransform: 'uppercase',
              }}
            >
              {headlineRest}
            </Text>
          ) : null}
        </View>

        {/* Spacer pushes the meta strip + closing card toward the bottom */}
        <View style={{ flexGrow: 1 }} />

        {/* Monospace meta strip */}
        <View
          style={{
            borderTopWidth: 1,
            borderTopColor: t.secondaryColor,
            borderBottomWidth: 1,
            borderBottomColor: t.secondaryColor,
            paddingVertical: 10,
            marginBottom: 24,
          }}
        >
          <Text
            style={{
              fontFamily: 'IBM Plex Mono',
              fontSize: 9,
              color: t.secondaryColor,
              letterSpacing: 1,
            }}
          >
            {meta}
          </Text>
        </View>

        {/* Closing call-out card — hidden entirely when no closing date is
            available (don't show "TBD"). */}
        {closing.date ? (
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
            <View
              style={{
                width: CALL_OUT_WIDTH,
                height: CALL_OUT_HEIGHT,
                backgroundColor: t.secondaryColor,
                padding: 14,
                justifyContent: 'center',
              }}
            >
              <Text
                style={{
                  fontFamily: 'IBM Plex Mono',
                  fontSize: 8,
                  color: t.surfaceColor,
                  textTransform: 'uppercase',
                  letterSpacing: 2,
                  marginBottom: 4,
                }}
              >
                Entries Close
              </Text>
              <Text
                style={{
                  fontFamily: t.displayFont,
                  fontSize: 13,
                  color: t.surfaceColor,
                  lineHeight: 1.2,
                }}
              >
                {closing.date}
              </Text>
            </View>
          </View>
        ) : null}

        {/* Date + venue baseline (small, balanced against the closing card) */}
        <View style={{ marginTop: 16 }}>
          <Text
            style={{
              fontFamily: 'IBM Plex Mono',
              fontSize: 9,
              color: t.secondaryColor,
              letterSpacing: 1,
            }}
          >
            {dateRange}
            {venue ? ` · ${venue}` : ''}
          </Text>
        </View>
      </View>
    </Page>
  );
}

interface HeadlineLine {
  text: string;
  accent: boolean;
}

/**
 * Stack the show name into 3 display lines with a 2-digit year as the bottom
 * line. Short names (≤3 words) get one word per line; longer names take the
 * first 3 words.
 *
 * Exported for tests.
 */
export function composeHeadlineLines(showName: string, startDate: string): HeadlineLine[] {
  const words = showName.trim().split(/\s+/).filter(Boolean);
  const top = words.slice(0, 3);
  const year = extractTwoDigitYear(startDate);
  // Pad to 3 lines when the show name is shorter, so the visual mass stays
  // consistent across short and long names.
  while (top.length < 3 && top.length > 0) {
    top.push('');
  }
  const lines: HeadlineLine[] = top.map((w, i) => ({
    text: w,
    // Middle line gets the accent color — gives the stack a focal point.
    accent: i === 1,
  }));
  lines.push({ text: `'${year}`, accent: true });
  return lines.filter(l => l.text.length > 0);
}

/**
 * MYK9-3125: the words of the show name after the three the headline stack holds. The stack alone
 * dropped them ("Spring Scent Work Trial" never printed), so the cover prints them under it.
 *
 * Exported for tests.
 */
export function composeHeadlineRemainder(showName: string): string {
  return showName.trim().split(/\s+/).filter(Boolean).slice(3).join(' ');
}

const HEADLINE_MAX_FONT_SIZE = 84;
// The cover's text column (page width less both 56pt margins) and an uppercase bold glyph's width.
const HEADLINE_COLUMN_WIDTH = 480;
const HEADLINE_GLYPH_EM = 0.72;
const HEADLINE_LETTER_SPACING = 3;

/**
 * MYK9-3125: the headline's size, shrunk so its longest word fits the column. One word is one line
 * and never wraps, so at the full 84pt a long word ("CHAMPIONSHIP") ran off the page edge.
 *
 * Exported for tests.
 */
export function posterHeadlineFontSize(lines: HeadlineLine[]): number {
  const longest = Math.max(1, ...lines.map(l => l.text.length));
  const fits = (HEADLINE_COLUMN_WIDTH / longest + HEADLINE_LETTER_SPACING) / HEADLINE_GLYPH_EM;
  return Math.min(HEADLINE_MAX_FONT_SIZE, Math.floor(fits));
}

function extractTwoDigitYear(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    // Fall back to the last 2 chars if the date is unparsable.
    return iso.slice(-2);
  }
  const y = d.getUTCFullYear() % 100;
  return y.toString().padStart(2, '0');
}

/**
 * One-line dense data strip for the Poster cover bottom rail.
 * Format: `LICENSE {n} · SECRETARY: {name} · CLOSING: {date} {time}`.
 *
 * Exported for tests.
 */
export function composeMetaStrip(ctx: CoverContext): string {
  const parts: string[] = [];
  const license = readLicense(ctx);
  if (license) parts.push(`LICENSE ${license}`);
  if (ctx.facts.secretary.name) {
    parts.push(`SECRETARY: ${ctx.facts.secretary.name.toUpperCase()}`);
  }
  if (ctx.facts.entry.closes) {
    parts.push(`CLOSING: ${ctx.facts.entry.closes.toUpperCase()}`);
  }
  // Always emit something — a bare org+year keeps the strip from looking empty
  // for sparse fixtures.
  if (parts.length === 0) {
    parts.push(`${ctx.org} PREMIUM LIST`);
  }
  return parts.join(' · ');
}

function readLicense(ctx: CoverContext): string | null {
  // Optional — not declared on GeneratedPremium today; read defensively in case
  // richer fixtures pass one through.
  const candidate = (ctx.data as { licenseNumber?: unknown }).licenseNumber;
  if (typeof candidate === 'string' && candidate.trim().length > 0) return candidate.trim();
  // Fall back to the first trial's eventNumber when no explicit license exists.
  const ev = ctx.facts.trials[0]?.eventNumber;
  return ev ? ev : null;
}

interface ClosingDisplay {
  date: string | null;
}

// The closing moment is the premium facts' own text (MYK9-2678): the day, the time and the zone,
// midnight included. It is long, so the card sets it smaller than a bare date.
export function composeClosing(closes: string | null): ClosingDisplay {
  return { date: closes };
}
