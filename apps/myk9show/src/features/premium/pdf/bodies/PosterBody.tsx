import { JudgeGridTable } from '../JudgeGridTable';
import { Fragment } from 'react';
import { Page, Text, View } from '@react-pdf/renderer';
import { TO_BE_ANNOUNCED_LABEL } from '@/lib/format/fallbackLabels';
import { judgeHeading } from './judgeLine';
import type { GeneratedPremium } from '../../../../types/premium-types';
import type { StyleTokens } from '../pdfStyles';
import { PdfFooter } from '../PdfFooter';
import { buildPremiumFacts } from '../../premiumFacts';

interface Props {
  data: GeneratedPremium;
  tokens: StyleTokens;
}

/**
 * Poster body — inner pages that follow the single-page hero cover. Keeps the
 * Archivo Black eyebrow labels for visual continuity with the cover but
 * switches to readable Inter body copy. The first inner page uses
 * `<View break>` to force a clean page break at the typography shift so
 * @react-pdf doesn't try to interleave the hero with body sections.
 */
const judgeLine = (j: { classes: string[] } & Parameters<typeof judgeHeading>[0]) =>
  j.classes.length ? `${judgeHeading(j)} (${j.classes.join(', ')})` : judgeHeading(j);

export function PosterBody({ data, tokens }: Props) {
  const f = buildPremiumFacts(data);
  const { secretary, chair, trials } = f;
  const labelStyle = {
    fontFamily: tokens.displayFont,
    fontSize: 11,
    color: tokens.accentColor,
    textTransform: 'uppercase' as const,
    letterSpacing: 1.5,
    marginBottom: 6,
  };
  const eyebrowStyle = {
    fontFamily: 'IBM Plex Mono',
    fontSize: 8,
    color: tokens.secondaryColor,
    textTransform: 'uppercase' as const,
    letterSpacing: 2,
  };
  const bodyStyle = {
    fontFamily: tokens.bodyFont,
    fontSize: tokens.bodyFontSize,
    color: tokens.textColor,
    lineHeight: 1.5,
    marginBottom: 18,
  };
  const sectionGap = { marginBottom: 22 };

  // An empty fact prints nothing: no placeholder, no dangling "Opens · Closes" (MYK9-2053).
  const entryWindowText = [
    f.entry.opens && `Opens ${f.entry.opens}`,
    f.entry.closes && `Closes ${f.entry.closes}`,
  ]
    .filter(Boolean)
    .join(' · ');
  const secretaryText = [
    secretary.name,
    secretary.email && `\n${secretary.email}`,
    secretary.phone && ` · ${secretary.phone}`,
    secretary.mailingAddress && `\n${secretary.mailingAddress}`,
  ]
    .filter(Boolean)
    .join('')
    .replace(/^\s*(· )?/, '');

  const hasOfficials = Boolean(chair || f.officers.length > 0 || f.committee.length > 0);
  const hasAccommodations = f.accommodations.length > 0;

  return (
    <Page
      size="LETTER"
      style={{
        backgroundColor: tokens.surfaceColor,
        padding: tokens.pagePadding,
        fontFamily: tokens.bodyFont,
        fontSize: tokens.bodyFontSize,
        color: tokens.textColor,
      }}
    >
      <PdfFooter style={data.style} color={tokens.secondaryColor} />
      {/* The body is its own Page, so it already starts on a fresh sheet: a `break` here
          made a blank page after the cover. */}
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          marginBottom: 28,
        }}
      >
        <Text style={eyebrowStyle}>{f.clubName}</Text>
        <Text style={eyebrowStyle}>The Trial</Text>
      </View>

      <View style={sectionGap}>
        <Text style={labelStyle}>Entry</Text>
        {/* INTENT: Online via myK9Show is the primary entry method — bolded
            here so exhibitors don't default to mail-in (which is slower and
            doesn't generate platform revenue). */}
        <Text style={{ ...bodyStyle, fontWeight: 700, marginBottom: 6 }}>
          Online entries via myK9Show
        </Text>
        <Text style={bodyStyle}>
          Pre-entry ${f.fees.preEntry ?? '—'}
          {f.fees.dayOf !== null ? ` · Day-of $${f.fees.dayOf}` : ''} ·{' '}
          {f.fees.paymentMethods.join(', ') || 'Payment methods to be announced'}.{'\n'}
          {entryWindowText ? `${entryWindowText}.` : ''}
          {f.entry.dayOfEntries ? ` ${f.entry.dayOfEntries}` : ''}
          {f.entry.drawPeriod ? ` ${f.entry.drawPeriod}` : ''}
        </Text>
      </View>

      {f.recordingFee && <Text style={{ ...bodyStyle, marginBottom: 22 }}>{f.recordingFee}</Text>}

      {f.entryLimit && <Text style={{ ...bodyStyle, marginBottom: 22 }}>{f.entryLimit}</Text>}

      {f.classChanges && <Text style={{ ...bodyStyle, marginBottom: 22 }}>{f.classChanges}</Text>}

      {f.showTerms.map(term => (
        <View key={term.label} style={sectionGap}>
          <Text style={labelStyle}>{term.label}</Text>
          <Text style={bodyStyle}>{term.text}</Text>
        </View>
      ))}

      {f.withdrawalPolicy && (
        <View style={sectionGap}>
          <Text style={labelStyle}>{f.withdrawalPolicy.label}</Text>
          <Text style={bodyStyle}>{f.withdrawalPolicy.text}</Text>
        </View>
      )}

      {f.scoutingStatement && (
        <View style={sectionGap}>
          <Text style={labelStyle}>{f.scoutingStatement.label}</Text>
          <Text style={bodyStyle}>{f.scoutingStatement.text}</Text>
        </View>
      )}

      {secretaryText && (
        <View style={sectionGap} wrap={false}>
          <Text style={labelStyle}>Trial Secretary</Text>
          <Text style={bodyStyle}>{secretaryText}</Text>
        </View>
      )}

      {hasOfficials && (
        <View style={sectionGap} wrap={false}>
          <Text style={labelStyle}>Officials</Text>
          <Text style={bodyStyle}>
            {chair ? `Chair: ${chair.name}` : ''}
            {chair?.email ? ` · ${chair.email}` : ''}
            {chair?.phone ? ` · ${chair.phone}` : ''}
            {chair?.mailingAddress ? `\n${chair.mailingAddress}` : ''}
          </Text>
          {f.officers.length > 0 && (
            <Text style={bodyStyle}>{f.officers.map(o => `${o.title}: ${o.name}`).join('\n')}</Text>
          )}
          {f.committee.length > 0 && (
            <Text style={bodyStyle}>Event Committee: {f.committee.join(', ')}</Text>
          )}
        </View>
      )}

      {/* Each trial is a run of page-level blocks, not one container: a container that has to
          split across pages is where react-pdf lays text over the bottom margin (MYK9-3125). */}
      {trials.map((trial, i) => (
        <Fragment key={i}>
          {/* The heading, name, date and first judge stay together; the rest may paginate. */}
          <View wrap={false}>
            {i === 0 && <Text style={labelStyle}>Trials &amp; Judges</Text>}
            <Text
              style={{
                fontFamily: tokens.displayFont,
                fontSize: 13,
                color: tokens.secondaryColor,
                marginBottom: 2,
              }}
            >
              {trial.name}
            </Text>
            <Text style={{ ...bodyStyle, marginBottom: 4 }}>
              {trial.date}
              {trial.startTime ? ` at ${trial.startTime}` : ''}
              {trial.eventNumber ? ` · Event ${trial.eventNumber}` : ''}
            </Text>
            {trial.judges[0] && (
              <Text style={bodyStyle}>Judged by {judgeLine(trial.judges[0])}</Text>
            )}
          </View>
          {trial.judges.slice(1).map((j, ji) => (
            <Text key={ji} style={bodyStyle} wrap={false}>
              {judgeLine(j)}
            </Text>
          ))}
          {trial.judgeGrid && (
            <JudgeGridTable
              grid={trial.judgeGrid}
              textStyle={{ ...bodyStyle, marginBottom: 0 }}
              borderColor={tokens.accentColor}
            />
          )}
          {trial.classLabels.length > 0 && (
            <Text style={{ ...bodyStyle, marginTop: 4 }}>{trial.classLabels.join(' · ')}</Text>
          )}
          {trial.classFees && <Text style={bodyStyle}>{trial.classFees}</Text>}
          {trial.waitlist && <Text style={bodyStyle}>{trial.waitlist}</Text>}
          <View style={{ height: i === trials.length - 1 ? 22 : 12 }} />
        </Fragment>
      ))}

      {f.showHours.trim() && (
        <>
          <View wrap={false} minPresenceAhead={50}>
            <Text style={labelStyle}>Show Hours</Text>
          </View>
          <Text style={{ ...bodyStyle, marginBottom: 22 }}>{f.showHours}</Text>
        </>
      )}

      {f.trialInformation.trim() && (
        <>
          <View wrap={false} minPresenceAhead={50}>
            <Text style={labelStyle}>About the Trial</Text>
          </View>
          <Text style={{ ...bodyStyle, marginBottom: 22 }}>{f.trialInformation}</Text>
        </>
      )}

      {f.vetClinic && (
        <View style={sectionGap} wrap={false}>
          <Text style={labelStyle}>On-Call Vet</Text>
          <Text style={bodyStyle}>
            {f.vetClinic.name}
            {'\n'}
            {f.vetClinic.address}
            {'\n'}
            {f.vetClinic.phone}
          </Text>
        </View>
      )}

      {hasAccommodations && (
        <>
          <View wrap={false} minPresenceAhead={60}>
            <Text style={labelStyle}>Accommodations</Text>
          </View>
          {f.accommodations.map((a, i) => (
            <Text
              key={i}
              style={
                i === f.accommodations.length - 1 ? { ...bodyStyle, marginBottom: 22 } : bodyStyle
              }
              wrap={false}
            >
              {a.name} — {a.address} · {a.phone}
            </Text>
          ))}
        </>
      )}

      {f.venueExtras.map(block => (
        <View key={block.title} style={sectionGap}>
          <View wrap={false} minPresenceAhead={50}>
            <Text style={labelStyle}>{block.title}</Text>
          </View>
          {block.entries.map((e, i) => (
            <Text key={i} style={bodyStyle}>
              {[e.name, e.detail].filter(Boolean).join(' — ')}
            </Text>
          ))}
        </View>
      ))}

      {f.hospitalityNotes && (
        <>
          <View wrap={false} minPresenceAhead={50}>
            <Text style={labelStyle}>Hospitality</Text>
          </View>
          <Text style={{ ...bodyStyle, marginBottom: 22 }}>{f.hospitalityNotes}</Text>
        </>
      )}

      {f.awardsDescription && (
        <>
          <View wrap={false} minPresenceAhead={50}>
            <Text style={labelStyle}>Awards</Text>
          </View>
          <Text style={{ ...bodyStyle, marginBottom: 22 }}>{f.awardsDescription}</Text>
        </>
      )}

      {f.additionalNotes && (
        <>
          <View wrap={false} minPresenceAhead={50}>
            <Text style={labelStyle}>Notes</Text>
          </View>
          <Text style={{ ...bodyStyle, marginBottom: 22 }}>{f.additionalNotes}</Text>
        </>
      )}

      {/* Closing call-out — kept intact across page breaks. */}
      <View
        wrap={false}
        style={{
          marginTop: 12,
          padding: 16,
          backgroundColor: tokens.secondaryColor,
        }}
      >
        <Text
          style={{
            fontFamily: 'IBM Plex Mono',
            fontSize: 8,
            color: tokens.surfaceColor,
            textTransform: 'uppercase',
            letterSpacing: 2,
            marginBottom: 4,
          }}
        >
          Entries Close
        </Text>
        <Text
          style={{
            fontFamily: tokens.displayFont,
            fontSize: 22,
            color: tokens.surfaceColor,
            lineHeight: 1.05,
          }}
        >
          {f.entry.closes ?? TO_BE_ANNOUNCED_LABEL}
        </Text>
      </View>
      {f.sportRules.length > 0 && (
        <>
          {f.sportRules.map((rule, i) => (
            <View
              key={rule.label}
              style={i === f.sportRules.length - 1 ? { marginBottom: 22 } : { marginBottom: 8 }}
              wrap={false}
            >
              {i === 0 && <Text style={labelStyle}>Rules &amp; Procedures</Text>}
              <Text style={{ ...bodyStyle, fontWeight: 700 }}>{rule.label}</Text>
              <Text style={bodyStyle}>{rule.text}</Text>
            </View>
          ))}
        </>
      )}
    </Page>
  );
}
