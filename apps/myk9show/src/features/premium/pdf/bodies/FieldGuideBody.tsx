// Numbered §00–§07 sections, each rendering its data as dense rows. Sections
// hide entirely when their data is empty. No multi-column at the body level —
// long sections flow vertically and react-pdf paginates.
import { JudgeGridTable } from '../JudgeGridTable';
import { judgeBlockText } from './judgeLine';
import { Page, Text, View } from '@react-pdf/renderer';
import type { GeneratedPremium } from '../../../../types/premium-types';
import type { StyleTokens } from '../pdfStyles';
import { PdfFooter } from '../PdfFooter';
import { buildPremiumFacts } from '../../premiumFacts';

interface Props {
  data: GeneratedPremium;
  tokens: StyleTokens;
}

export function FieldGuideBody({ data, tokens }: Props) {
  const f = buildPremiumFacts(data);
  const { secretary, chair, trials } = f;
  const monoFont = tokens.monoFont ?? 'IBM Plex Mono';

  const rowStyle = {
    flexDirection: 'row' as const,
    paddingVertical: 2,
  };
  const labelStyle = {
    fontFamily: monoFont,
    fontSize: 8,
    color: tokens.secondaryColor,
    width: 90,
    textTransform: 'uppercase' as const,
    letterSpacing: 1,
  };
  // flex:1 is correct only inside rowStyle (flexDirection:'row') cells where it
  // takes remaining horizontal space. In column contexts (standalone paragraphs)
  // flex:1 makes @react-pdf compute height as 0, causing sections to overlap.
  const valueStyle = {
    fontFamily: tokens.bodyFont,
    fontSize: 9,
    color: tokens.textColor,
    flex: 1,
    lineHeight: 1.4,
  };
  const bodyStyle = {
    fontFamily: tokens.bodyFont,
    fontSize: 9,
    color: tokens.textColor,
    lineHeight: 1.4,
  };
  const blockStyle = { marginBottom: 14 };

  const hasOverview = Boolean(f.trialInformation.trim());
  const hasOfficials = Boolean(
    chair || secretary.name || f.officers.length > 0 || f.committee.length > 0
  );
  const hasJudges = trials.some(t => t.judges.length > 0);
  const hasClasses = trials.length > 0;
  const hasEntry = Boolean(
    f.entry.opens ||
    f.entry.closes ||
    f.entry.dayOfEntries ||
    f.entry.drawPeriod ||
    f.fees.preEntry ||
    f.fees.dayOf ||
    f.recordingFee ||
    f.entryLimit ||
    f.classChanges ||
    f.showTerms.length > 0 ||
    f.withdrawalPolicy ||
    f.scoutingStatement
  );
  const hasSchedule = Boolean(f.showHours.trim());
  const hasLocation = Boolean(
    f.venue || f.accommodations.length > 0 || f.vetClinic || f.venueExtras.length > 0
  );
  const hasNotices = Boolean(f.additionalNotes || f.hospitalityNotes || f.awardsDescription);

  const renderHeader = (num: string, title: string) => (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'baseline',
        marginBottom: 6,
        borderBottomWidth: 0.5,
        borderBottomColor: tokens.accentColor,
        paddingBottom: 3,
      }}
    >
      <Text
        style={{
          fontFamily: monoFont,
          fontSize: 11,
          color: tokens.accentColor,
          marginRight: 8,
        }}
      >
        {num}
      </Text>
      <Text
        style={{
          fontFamily: tokens.bodyFont,
          fontSize: 11,
          fontWeight: 700,
          textTransform: 'uppercase',
          letterSpacing: 1,
          color: tokens.textColor,
        }}
      >
        {title}
      </Text>
    </View>
  );

  return (
    <Page
      size="LETTER"
      style={{
        backgroundColor: tokens.surfaceColor,
        padding: tokens.pagePadding,
        fontFamily: tokens.bodyFont,
        fontSize: 9,
        color: tokens.textColor,
      }}
    >
      <PdfFooter style={data.style} color={tokens.secondaryColor} />
      {hasOverview && (
        <View style={blockStyle} wrap={false}>
          {renderHeader('§00', 'Overview')}
          <Text style={bodyStyle}>{f.trialInformation}</Text>
        </View>
      )}

      {hasOfficials && (
        <View style={blockStyle} wrap={false}>
          {renderHeader('§01', 'Officials')}
          {chair && (
            <View style={rowStyle}>
              <Text style={labelStyle}>Chair</Text>
              <Text style={valueStyle}>
                {chair.name}
                {chair.email ? ` · ${chair.email}` : ''}
                {chair.phone ? ` · ${chair.phone}` : ''}
                {chair.mailingAddress ? `\n${chair.mailingAddress}` : ''}
              </Text>
            </View>
          )}
          {secretary.name && (
            <View style={rowStyle}>
              <Text style={labelStyle}>Secretary</Text>
              <Text style={valueStyle}>
                {secretary.name}
                {secretary.email ? ` · ${secretary.email}` : ''}
                {secretary.phone ? ` · ${secretary.phone}` : ''}
                {secretary.mailingAddress ? `\n${secretary.mailingAddress}` : ''}
              </Text>
            </View>
          )}
          {f.officers.map(o => (
            <View key={`${o.title}-${o.name}`} style={rowStyle}>
              <Text style={labelStyle}>{o.title}</Text>
              <Text style={valueStyle}>{o.name}</Text>
            </View>
          ))}
          {f.committee.length > 0 && (
            <View style={rowStyle}>
              <Text style={labelStyle}>Event Committee</Text>
              <Text style={valueStyle}>{f.committee.join(', ')}</Text>
            </View>
          )}
        </View>
      )}

      {hasJudges && (
        <View style={blockStyle} wrap={false}>
          {renderHeader('§02', 'Judges')}
          {trials.flatMap((trial, ti) =>
            trial.judges.map((j, ji) => (
              <View key={`${ti}-${ji}`} style={rowStyle}>
                <Text style={labelStyle}>{trial.name}</Text>
                <Text style={valueStyle}>{judgeBlockText(j)}</Text>
              </View>
            ))
          )}
        </View>
      )}

      {trials.some(t => t.judgeGrid) && (
        <View style={blockStyle}>
          <View wrap={false} minPresenceAhead={100}>
            {renderHeader('§02a', 'Judging Assignments')}
          </View>
          {trials.map(
            (trial, i) =>
              trial.judgeGrid && (
                <View key={i}>
                  <Text style={{ ...bodyStyle, fontWeight: 700, marginBottom: 2 }}>
                    {trial.name} - {trial.date}
                  </Text>
                  <JudgeGridTable
                    grid={trial.judgeGrid}
                    textStyle={bodyStyle}
                    borderColor={tokens.accentColor}
                  />
                </View>
              )
          )}
        </View>
      )}

      {hasClasses && (
        <View style={blockStyle} wrap={false}>
          {renderHeader('§03', 'Classes')}
          {trials.map((trial, i) => (
            <View key={i} style={{ marginBottom: 6 }}>
              <Text style={{ ...bodyStyle, fontWeight: 700, marginBottom: 2 }}>
                {trial.name} — {trial.date}
                {trial.eventNumber ? ` · Event ${trial.eventNumber}` : ''}
              </Text>
              {trial.classLabels.length > 0 && (
                <Text style={bodyStyle}>{trial.classLabels.join(' · ')}</Text>
              )}
              {trial.classFees && <Text style={bodyStyle}>{trial.classFees}</Text>}
              {trial.waitlist && <Text style={bodyStyle}>{trial.waitlist}</Text>}
            </View>
          ))}
        </View>
      )}

      {hasEntry && (
        // MYK9-1976: with the policy in it the block may break across pages, so it is never cut.
        <View style={blockStyle} wrap={Boolean(f.withdrawalPolicy)}>
          {renderHeader('§04', 'Entry')}
          {/* INTENT: Online via myK9Show is the primary entry method —
              listed first and bolded so this reference layout doesn't bury
              the revenue-generating channel beneath dates and fees. */}
          <View style={rowStyle}>
            <Text style={labelStyle}>Method</Text>
            <Text style={{ ...valueStyle, fontWeight: 700 }}>Online entries via myK9Show</Text>
          </View>
          {f.entry.opens && (
            <View style={rowStyle}>
              <Text style={labelStyle}>Opens</Text>
              <Text style={valueStyle}>{f.entry.opens}</Text>
            </View>
          )}
          {f.entry.closes && (
            <View style={rowStyle}>
              <Text style={labelStyle}>Closes</Text>
              <Text style={valueStyle}>{f.entry.closes}</Text>
            </View>
          )}
          {f.entry.dayOfEntries && (
            <View style={rowStyle}>
              <Text style={labelStyle}>Day-of entries</Text>
              <Text style={valueStyle}>{f.entry.dayOfEntries}</Text>
            </View>
          )}
          {f.entry.drawPeriod && (
            <View style={rowStyle}>
              <Text style={labelStyle}>Random draw</Text>
              <Text style={valueStyle}>{f.entry.drawPeriod}</Text>
            </View>
          )}
          {(f.fees.preEntry || f.fees.dayOf) && (
            <View style={rowStyle}>
              <Text style={labelStyle}>Fees</Text>
              <Text style={valueStyle}>
                Pre-entry ${f.fees.preEntry ?? '—'}
                {f.fees.dayOf !== null ? ` · Day-of $${f.fees.dayOf}` : ''}
              </Text>
            </View>
          )}
          {f.recordingFee && (
            <View style={rowStyle}>
              <Text style={labelStyle}>Recording fee</Text>
              <Text style={valueStyle}>{f.recordingFee}</Text>
            </View>
          )}
          {f.entryLimit && (
            <View style={rowStyle}>
              <Text style={labelStyle}>Entry limit</Text>
              <Text style={valueStyle}>{f.entryLimit}</Text>
            </View>
          )}
          {f.classChanges && (
            <View style={rowStyle}>
              <Text style={labelStyle}>Class changes</Text>
              <Text style={valueStyle}>{f.classChanges}</Text>
            </View>
          )}
          {f.showTerms.map(term => (
            <View key={term.label} style={rowStyle}>
              <Text style={labelStyle}>{term.label}</Text>
              <Text style={valueStyle}>{term.text}</Text>
            </View>
          ))}
          {f.withdrawalPolicy && (
            <View style={rowStyle}>
              <Text style={labelStyle}>{f.withdrawalPolicy.label}</Text>
              <Text style={valueStyle}>{f.withdrawalPolicy.text}</Text>
            </View>
          )}
          {f.scoutingStatement && (
            <View style={rowStyle}>
              <Text style={labelStyle}>{f.scoutingStatement.label}</Text>
              <Text style={valueStyle}>{f.scoutingStatement.text}</Text>
            </View>
          )}
        </View>
      )}

      {/* source: narratives.showHours — closest existing field; spec accepted this proxy in Phase 4 review. */}
      {hasSchedule && (
        <View style={blockStyle} wrap={false}>
          {renderHeader('§05', 'Schedule')}
          <Text style={bodyStyle}>{f.showHours}</Text>
        </View>
      )}

      {hasLocation && (
        <View style={blockStyle} wrap={f.venueExtras.length > 0}>
          <View wrap={false} minPresenceAhead={100}>
            {renderHeader('§06', 'Location')}
          </View>
          {f.venue && (
            <View style={rowStyle}>
              <Text style={labelStyle}>Venue</Text>
              <Text style={valueStyle}>{f.venue}</Text>
            </View>
          )}
          {f.vetClinic && (
            <View style={rowStyle}>
              <Text style={labelStyle}>Vet</Text>
              <Text style={valueStyle}>
                {f.vetClinic.name} · {f.vetClinic.address}
                {f.vetClinic.phone ? ` · ${f.vetClinic.phone}` : ''}
              </Text>
            </View>
          )}
          {f.accommodations.map((a, i) => (
            <View key={i} style={rowStyle}>
              <Text style={labelStyle}>Lodging</Text>
              <Text style={valueStyle}>
                {a.name} · {a.address}
                {a.phone ? ` · ${a.phone}` : ''}
              </Text>
            </View>
          ))}
          {f.venueExtras.flatMap(block =>
            block.entries.map((e, i) => (
              <View key={`${block.title}-${i}`} style={rowStyle}>
                <Text style={labelStyle}>{block.title}</Text>
                <Text style={valueStyle}>{[e.name, e.detail].filter(Boolean).join(' · ')}</Text>
              </View>
            ))
          )}
        </View>
      )}

      {hasNotices && (
        <View style={blockStyle} wrap={false}>
          {renderHeader('§07', 'Notices')}
          {f.additionalNotes && (
            <Text style={{ ...bodyStyle, marginBottom: 4 }}>{f.additionalNotes}</Text>
          )}
          {f.hospitalityNotes && (
            <Text style={{ ...bodyStyle, marginBottom: 4 }}>{f.hospitalityNotes}</Text>
          )}
          {f.awardsDescription && <Text style={bodyStyle}>{f.awardsDescription}</Text>}
        </View>
      )}

      {f.sportRules.map((rule, i) => (
        <View key={rule.label} style={blockStyle} wrap={false}>
          {i === 0 && renderHeader('§08', 'Rules')}
          <Text style={{ ...bodyStyle, fontWeight: 700, marginBottom: 2 }}>{rule.label}</Text>
          <Text style={bodyStyle}>{rule.text}</Text>
        </View>
      ))}
    </Page>
  );
}
