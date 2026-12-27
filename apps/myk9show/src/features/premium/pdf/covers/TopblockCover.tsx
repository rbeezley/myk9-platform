/**
 * MYK9-3403: the Banner cover, set as the public Banner page is: a band in the club's color with
 * the club and the show's name, the facts in a strip, then the trials and judges.
 */
import { compareLevelsByProgression } from '../bodies/classOrder';
import { Image, Page, Text, View } from '@react-pdf/renderer';
import type { CoverContext } from './coverContext';
import {
  coverLogo,
  coverTitleSize,
  offeredNames,
  coverAllTrialsJudges,
  coverTrialJudges,
} from './coverFacts';
import { CoverTrialJudgesCell } from './CoverTrialJudgesCell';
import { bannerPdfColors } from '../bannerColors';
import { PdfFooter } from '../PdfFooter';

/** Past this many trials the cover names the judges in one line instead of a row per trial. */
const MAX_TRIAL_ROWS = 6;

export function renderTopblockCover(ctx: CoverContext) {
  const { t, data, facts, club, venue, org, inkSaver } = ctx;
  const colors = bannerPdfColors(data, inkSaver ?? false);
  const logo = coverLogo(ctx);
  const offered = offeredNames(ctx);
  const trials = facts.trials;
  const levels = [...offered.levels].sort((x, y) => compareLevelsByProgression(x, y, data.org));
  const { preEntry, dayOf } = facts.fees;
  const { opens, closes } = facts.entry;
  const classesDiffer = trials.some(trial => trial.classFees);
  // Long names and judge lines take room, so the cover closes up around them.
  const longJudges =
    trials.length > 3 && data.trials.some(trial => coverTrialJudges(trial).length > 60);
  const tight = longJudges || trials.length > 4 || facts.showName.length + club.length > 100;
  const gap = tight ? 8 : 14;
  const display = { fontFamily: t.displayFont, fontWeight: 800 } as const;
  const label = { fontSize: 10, fontWeight: 700, color: colors.accent } as const;
  const heading = {
    ...display,
    fontSize: 15,
    borderBottomWidth: 1.5,
    paddingBottom: 2,
    marginBottom: 4,
  } as const;
  const cells = [
    facts.dateRange ? { label: 'Trial dates', value: facts.dateRange, detail: [] } : null,
    preEntry !== null && preEntry > 0
      ? {
          label: 'Entry fee',
          value: `$${preEntry}`,
          detail: [
            classesDiffer ? 'some classes differ' : 'per dog, per class',
            dayOf !== null && dayOf !== preEntry ? `$${dayOf} day of the trial` : '',
          ].filter(Boolean),
        }
      : null,
    venue ? { label: 'Venue', value: venue, detail: [] } : null,
  ].filter(cell => cell !== null);

  return (
    <Page
      size="LETTER"
      style={{
        backgroundColor: '#ffffff',
        fontFamily: t.bodyFont,
        fontSize: 11,
        color: t.textColor,
        paddingBottom: 40,
      }}
    >
      <PdfFooter style={data.style} color={colors.accent} />
      <View
        style={{
          backgroundColor: colors.band,
          color: colors.onBand,
          paddingHorizontal: 40,
          paddingTop: tight ? 22 : 34,
          paddingBottom: tight ? 20 : 30,
          // Ink saver leaves the band white, so a rule closes it instead.
          ...(inkSaver ? { borderBottomWidth: 2 } : {}),
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          {logo && (
            <Image
              src={logo}
              style={{ width: 52, height: 52, objectFit: 'contain', backgroundColor: '#ffffff' }}
            />
          )}
          <Text style={{ ...display, fontSize: 22, flex: 1 }}>{club}</Text>
        </View>
        <Text style={{ fontWeight: 700, fontSize: 13, marginTop: gap * 2 }}>
          Official Premium List · {org}
        </Text>
        <Text
          style={{
            ...display,
            fontSize: coverTitleSize(facts.showName, tight ? 34 : 52, 530),
            lineHeight: 1.05,
            marginTop: 6,
          }}
        >
          {facts.showName}
        </Text>
        {trials.length > 0 && (
          <Text style={{ fontSize: 14, marginTop: 8 }}>
            {trials.length} {trials.length === 1 ? 'trial' : 'trials'}
          </Text>
        )}
      </View>

      <View style={{ paddingHorizontal: 40 }}>
        {cells.length > 0 && (
          <View style={{ flexDirection: 'row', marginTop: gap }}>
            {cells.map((cell, index) => (
              <View
                key={cell.label}
                style={{
                  flex: 1,
                  paddingHorizontal: 8,
                  borderLeftWidth: index === 0 ? 0 : 0.75,
                  borderLeftColor: '#d8d8d4',
                }}
              >
                <Text style={label}>{cell.label}</Text>
                <Text
                  style={{ ...display, fontSize: cell.value.length > 14 ? 14 : 22, marginTop: 3 }}
                >
                  {cell.value}
                </Text>
                {cell.detail.map(line => (
                  <Text key={line}>{line}</Text>
                ))}
              </View>
            ))}
          </View>
        )}
        <View
          style={{
            flexDirection: 'row',
            gap: 16,
            marginTop: gap,
            paddingTop: 6,
            paddingBottom: 8,
            borderTopWidth: 0.75,
            borderTopColor: '#d8d8d4',
            borderBottomWidth: 2.25,
          }}
        >
          {opens && (
            <View style={{ flex: 1 }}>
              <Text style={label}>Entries open</Text>
              <Text style={{ fontWeight: 700 }}>{opens}</Text>
            </View>
          )}
          {closes && (
            <View style={{ flex: 1 }}>
              <Text style={label}>Entries close</Text>
              <Text style={{ fontWeight: 700 }}>{closes}</Text>
            </View>
          )}
        </View>

        {trials.length > 0 && (
          <View style={{ marginTop: gap }}>
            <Text style={heading}>Trials and judges</Text>
            {trials.length > MAX_TRIAL_ROWS ? (
              <Text>
                {trials.length} trials
                {` · ${coverAllTrialsJudges({ data })}`}
              </Text>
            ) : (
              trials.map((trial, i) => (
                <View
                  key={i}
                  style={{
                    flexDirection: 'row',
                    gap: 8,
                    paddingVertical: 4,
                    borderBottomWidth: 0.5,
                    borderBottomColor: '#d8d8d4',
                    fontSize: 10,
                  }}
                >
                  <View style={{ flex: 1.2 }}>
                    <Text style={{ fontWeight: 700 }}>{trial.name}</Text>
                    <Text>{trial.date}</Text>
                  </View>
                  <Text style={{ flex: 1.6 }}>
                    {[
                      ...new Set(
                        (data.trials[i]?.classes ?? [])
                          .map(cls => cls.element.trim() || cls.name?.trim() || '')
                          .filter(Boolean)
                      ),
                    ].join(', ')}
                  </Text>
                  <CoverTrialJudgesCell
                    trial={data.trials[i]}
                    style={{ flex: 1.2, textAlign: 'right' }}
                  />
                </View>
              ))
            )}
          </View>
        )}

        {offered.elements.length > 0 && (
          <View style={{ marginTop: gap }}>
            <Text style={heading}>Classes offered</Text>
            <Text style={{ fontWeight: 700 }}>{offered.elements.join(', ')}</Text>
            {levels.length > 0 && <Text>{levels.join(', ')}</Text>}
          </View>
        )}
      </View>

      <View style={{ flexGrow: 1 }} />
      <Text
        style={{
          fontWeight: 700,
          fontSize: 12,
          backgroundColor: colors.fill,
          paddingHorizontal: 40,
          paddingVertical: 12,
        }}
      >
        Enter online at myk9show.com
      </Text>
    </Page>
  );
}
