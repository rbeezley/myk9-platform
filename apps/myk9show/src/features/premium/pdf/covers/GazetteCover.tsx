import { Image, Page, Text, View } from '@react-pdf/renderer';
import type { CoverContext } from './coverContext';
import { formatPremiumDate } from '../pdfStyles';
import {
  MIDDOT,
  buildJudgeStrip,
  clubAtSentenceStart,
  composeFallbackArticle,
  extractCityState,
} from './gazetteHelpers';
import { makeClassComparator, compareLevelsByProgression } from '../bodies/classOrder';
import { PdfFooter } from '../PdfFooter';
import type { RegistryId } from '@/features/registries';
import { premiumOrgOf } from '../../premiumOrg';

// ─── Layout constants ────────────────────────────────────────────────────────
// Hoisted from inline literals so a designer can tune the masthead in one
// place without grepping for magic numbers.

const MASTHEAD_FONT_SIZE = 36;
const LETTER_SPACE_TIGHT = 1;
const LETTER_SPACE_WIDE = 2;

/**
 * Gazette cover — newspaper masthead. Large Playfair club name, thin rule,
 * small-caps meta row, feature article headline + body, sepia-bordered photo
 * placeholder, and a judges strip across the bottom.
 *
 * Org-conditional: AKC mastheads append a "License No." segment when the
 * underlying premium carries an event number on the first trial; UKC omits it.
 */
export function renderGazetteCover(ctx: CoverContext) {
  const { t, data, facts, dateRange, club, venue, org } = ctx;
  const coverImageUrl = data.supplemental.coverImageUrl?.trim() || null;

  // The data shape doesn't carry a dedicated AKC license field. The first
  // trial's eventNumber is the closest analogue (e.g., "AKC-2026-001"); show
  // it on AKC mastheads only so the gazette label has parity with sanction
  // expectations without inventing a new field.
  const akcLicenseNumber = org === 'AKC' ? (facts.trials[0]?.eventNumber ?? null) : null;
  // CoverContext.org is a loose `string` (not the narrower GeneratedPremium.org union). Premium
  // generation is offered for AKC, UKC and ASCA (MYK9-2225); anything else falls back to AKC
  // rather than let an unrecognized id throw mid-render. ASCA must keep its own level ladder.
  const registryId: RegistryId = premiumOrgOf(org) ?? 'AKC';
  const classComparator = makeClassComparator(registryId);

  // Pull a city/state-ish fragment from the venue address. Newspaper
  // mastheads want a place tag, not a full street address.
  const cityState = extractCityState(venue);

  const headline =
    club && facts.showName
      ? `${clubAtSentenceStart(club)} to Hold ${facts.showName}`
      : 'Premium Information';

  const welcome =
    data.narratives &&
    typeof (data.narratives as Record<string, unknown>).welcomeFromChair === 'string'
      ? ((data.narratives as Record<string, string>).welcomeFromChair ?? '')
      : '';
  const usesWelcome = welcome.trim().length >= 20;
  const article = usesWelcome
    ? welcome
    : composeFallbackArticle(club, facts.showName, venue, dateRange);
  // The welcome replaces the article, which is where the venue printed, so the dateline carries
  // it then (MYK9-2245).
  const dateline = usesWelcome && venue ? `${dateRange} ${MIDDOT} ${venue}` : dateRange;

  // Flatten judges across all trials, dedup by name, take up to JUDGES_STRIP_MAX.
  const judgeStrip = buildJudgeStrip(data.trials);

  // "At a Glance" lines used by the cover-image fallback panel below.
  const trials = data.trials ?? [];
  const allClasses = trials
    .flatMap(tr => tr.classes ?? [])
    .slice()
    .sort(classComparator);
  const elements = Array.from(new Set(allClasses.map(c => c.element))).filter(Boolean);
  const levels = Array.from(new Set(allClasses.map(c => c.level)))
    .filter(Boolean)
    .sort((a, b) => compareLevelsByProgression(a, b, registryId));
  const atAGlanceLines: Array<{ label: string; value: string }> = [];
  if (trials.length > 0) {
    atAGlanceLines.push({
      label: 'Trials',
      value: `${trials.length} ${MIDDOT} ${formatPremiumDate(facts.startDate)}`,
    });
  }
  if (elements.length > 0) {
    atAGlanceLines.push({ label: 'Elements', value: elements.join(` ${MIDDOT} `) });
  }
  if (levels.length > 0) {
    atAGlanceLines.push({ label: 'Levels', value: levels.join(` ${MIDDOT} `) });
  }
  atAGlanceLines.push({ label: 'Sanctioning', value: org });
  if (facts.entry.closes) {
    atAGlanceLines.push({ label: 'Entries Close', value: facts.entry.closes });
  }

  return (
    <Page
      size="LETTER"
      style={{
        backgroundColor: t.surfaceColor,
        padding: t.pagePadding,
        color: t.textColor,
        fontFamily: t.bodyFont,
        fontSize: t.bodyFontSize,
      }}
    >
      <PdfFooter style={data.style} color={t.secondaryColor} />
      {/* Masthead */}
      <Text
        style={{
          fontFamily: t.displayFont,
          fontSize: MASTHEAD_FONT_SIZE,
          fontWeight: 700,
          textTransform: 'uppercase',
          textAlign: 'center',
          color: t.textColor,
          letterSpacing: LETTER_SPACE_TIGHT,
        }}
      >
        {club || 'Premium Gazette'}
      </Text>
      <View
        style={{
          borderBottomWidth: 1,
          borderBottomColor: t.secondaryColor,
          marginVertical: 8,
        }}
      />
      <Text
        style={{
          fontFamily: t.bodyFont,
          fontSize: 8,
          textTransform: 'uppercase',
          letterSpacing: LETTER_SPACE_WIDE,
          textAlign: 'center',
          color: t.secondaryColor,
          marginBottom: 4,
        }}
      >
        VOL. I {MIDDOT} {formatPremiumDate(facts.startDate)}
        {cityState ? ` ${MIDDOT} ${cityState}` : ''}
        {akcLicenseNumber ? ` ${MIDDOT} LICENSE NO. ${akcLicenseNumber}` : ''}
      </Text>
      <View
        style={{
          borderBottomWidth: 1,
          borderBottomColor: t.secondaryColor,
          marginVertical: 8,
        }}
      />

      {/* Feature article */}
      <Text
        style={{
          fontFamily: t.displayFont,
          fontSize: 22,
          color: t.textColor,
          marginTop: 16,
          marginBottom: 6,
          lineHeight: 1.2,
        }}
      >
        {headline}
      </Text>
      <Text
        style={{
          fontFamily: t.displayFont,
          fontStyle: 'italic',
          fontSize: 11,
          color: t.secondaryColor,
          marginBottom: 12,
        }}
      >
        {dateline}
      </Text>
      <Text
        style={{
          fontFamily: t.bodyFont,
          fontSize: t.bodyFontSize,
          color: t.textColor,
          lineHeight: 1.5,
        }}
      >
        {article}
      </Text>

      {coverImageUrl ? (
        <View
          style={{
            marginVertical: 24,
            borderWidth: 1,
            borderColor: t.accentColor,
            height: 176,
          }}
        >
          <Image
            src={coverImageUrl}
            style={{ height: '100%', width: '100%', objectFit: 'cover' }}
          />
        </View>
      ) : (
        <View
          style={{
            borderWidth: 1,
            borderColor: t.accentColor,
            borderStyle: 'solid',
            padding: 16,
            marginVertical: 24,
            backgroundColor: t.surfaceColor,
          }}
        >
          <Text
            style={{
              fontFamily: t.displayFont,
              fontSize: 9,
              color: t.accentColor,
              textTransform: 'uppercase',
              letterSpacing: LETTER_SPACE_WIDE,
              marginBottom: 8,
            }}
          >
            At a Glance
          </Text>
          {atAGlanceLines.map((line, i) => (
            <View key={i} style={{ flexDirection: 'row', marginBottom: 4 }}>
              <Text
                style={{
                  width: 90,
                  fontSize: 8,
                  color: t.secondaryColor,
                  textTransform: 'uppercase',
                  letterSpacing: LETTER_SPACE_TIGHT,
                }}
              >
                {line.label}
              </Text>
              <Text style={{ flex: 1, fontSize: 10, color: t.textColor }}>{line.value}</Text>
            </View>
          ))}
        </View>
      )}

      {/* Judges strip */}
      {judgeStrip.length > 0 && (
        <>
          <View
            style={{
              borderTopWidth: 1,
              borderTopColor: t.secondaryColor,
              marginTop: 8,
              paddingTop: 8,
            }}
          />
          <Text
            style={{
              fontFamily: t.bodyFont,
              fontSize: 7,
              textTransform: 'uppercase',
              letterSpacing: LETTER_SPACE_WIDE,
              color: t.secondaryColor,
              marginBottom: 4,
            }}
          >
            Judging Panel
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {judgeStrip.map((entry, i) => (
              <Text
                key={i}
                style={{
                  fontFamily: t.bodyFont,
                  fontSize: 9,
                  color: t.textColor,
                  marginRight: 12,
                }}
              >
                {entry}
              </Text>
            ))}
          </View>
        </>
      )}
    </Page>
  );
}
