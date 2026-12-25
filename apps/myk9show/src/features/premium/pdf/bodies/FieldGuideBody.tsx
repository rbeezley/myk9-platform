// MYK9-3399: the park-guide inside pages, headed like the public Field Guide page. Sections hide
// when their data is empty; long ones flow and react-pdf paginates.
import { Fragment, type ReactNode } from 'react';
import { Page, Text, View } from '@react-pdf/renderer';
import { JudgeGridTable } from '../JudgeGridTable';
import { judgeBlockText } from './judgeLine';
import { FeeBoxes, RunningHeader } from './inside';
import type { GeneratedPremium } from '../../../../types/premium-types';
import type { StyleTokens } from '../pdfStyles';
import { PdfFooter } from '../PdfFooter';
import { buildPremiumFacts } from '../../premiumFacts';

interface Props {
  data: GeneratedPremium;
  tokens: StyleTokens;
}

/** Past this many characters a pair of blocks is stacked, so neither is cut at a page edge. */
const SIDE_BY_SIDE_LIMIT = 500;

type Block = { title: string; text: string } | null;

const lines = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join('\n');
const inline = (...parts: (string | null | undefined | false)[]) =>
  parts.filter(Boolean).join(' · ');

export function FieldGuideBody({ data, tokens }: Props) {
  const f = buildPremiumFacts(data);
  const { secretary, chair, trials } = f;
  const heading = {
    fontFamily: tokens.displayFont,
    fontWeight: 800 as const,
    fontSize: 14,
    color: tokens.secondaryColor,
    borderBottomWidth: 1.5,
    borderBottomColor: tokens.secondaryColor,
    paddingBottom: 3,
    marginBottom: 7,
  };
  // react-pdf measures lineHeight against the element's own size, so the size is named here.
  const body = { fontSize: tokens.bodyFontSize, lineHeight: 1.45, marginBottom: 3 };
  const label = { fontSize: 9, fontWeight: 700 as const, color: tokens.accentColor };
  const section = { marginBottom: 16 };
  const hairline = { borderBottomWidth: 0.75, borderBottomColor: tokens.secondaryColor };

  // A block that may split is a run of page-level siblings, as in PosterBody: react-pdf honors
  // minPresenceAhead only there, and lays text over the margin when a container splits (MYK9-3125).
  const block = (title: string, children: ReactNode, wrap = false) =>
    wrap ? (
      <>
        <View wrap={false} minPresenceAhead={110}>
          <Text style={heading}>{title}</Text>
        </View>
        {children}
        <View style={{ height: section.marginBottom }} />
      </>
    ) : (
      <View style={section} wrap={false}>
        <Text style={heading}>{title}</Text>
        {children}
      </View>
    );
  const text = (value: string) => <Text style={body}>{value}</Text>;
  // Short prose stays with its heading; only long prose may split across pages.
  const prose = (title: string, value: string) =>
    block(title, text(value), value.length >= SIDE_BY_SIDE_LIMIT);

  const pair = (left: Block, right: Block) => {
    const present = [left, right].filter((item): item is NonNullable<Block> => !!item);
    if (present.length === 0) return null;
    const short = present.every(item => item.text.length < SIDE_BY_SIDE_LIMIT);
    if (!short) {
      return present.map(item => (
        <Fragment key={item.title}>{prose(item.title, item.text)}</Fragment>
      ));
    }
    return (
      <View style={{ flexDirection: 'row', gap: 20 }} wrap={false}>
        {[left, right].map((item, i) => (
          <View key={i} style={{ flex: 1 }}>
            {item && block(item.title, text(item.text))}
          </View>
        ))}
      </View>
    );
  };

  const secretaryBlock: Block = secretary.name
    ? {
        title: 'Trial Secretary',
        text: lines(
          secretary.name,
          inline(secretary.email, secretary.phone),
          secretary.mailingAddress
        ),
      }
    : null;
  const chairBlock: Block = chair
    ? {
        title: 'Trial Chairman',
        text: lines(chair.name, inline(chair.email, chair.phone), chair.mailingAddress),
      }
    : null;
  const hoursBlock: Block = f.showHours.trim() ? { title: 'Show Hours', text: f.showHours } : null;
  const hospitalityBlock: Block = f.hospitalityNotes
    ? { title: 'Hospitality', text: f.hospitalityNotes }
    : null;
  const vetBlock: Block = f.vetClinic
    ? {
        title: 'Veterinary Services',
        text: lines(f.vetClinic.name, f.vetClinic.address, f.vetClinic.phone),
      }
    : null;
  const stayBlock: Block = f.accommodations.length
    ? {
        title: 'Accommodations',
        text: f.accommodations.map(a => inline(a.name, a.address, a.phone)).join('\n'),
      }
    : null;

  const entryRows: [string, string | null | undefined][] = [
    ['Day-of entries', f.entry.dayOfEntries],
    ['Random draw', f.entry.drawPeriod],
    ['Recording fee', f.recordingFee],
    ['Entry limit', f.entryLimit],
    ['Class changes', f.classChanges],
    ...[...f.showTerms, f.withdrawalPolicy, f.scoutingStatement].flatMap(term =>
      term ? [[term.label, term.text] as [string, string]] : []
    ),
  ];
  const entryWindow: [string, ReactNode][] = [];
  if (f.entry.opens) entryWindow.push(['Entries open', f.entry.opens]);
  if (f.entry.closes) entryWindow.push(['Entries close', f.entry.closes]);
  // INTENT: online entry through myK9Show is the primary method, named beside the dates.
  entryWindow.push([
    'Entry method',
    <Text key="method" style={{ fontWeight: 700 }}>
      Online entries via myK9Show
    </Text>,
  ]);

  const classNotes = trials.flatMap(trial => {
    const labels = trial.judgeGrid ? '' : trial.classLabels.join(' · ');
    return labels || trial.classFees || trial.waitlist ? [{ trial, labels }] : [];
  });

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
      <RunningHeader facts={f} tokens={tokens} band />

      <View style={section}>
        <View wrap={false}>
          <Text style={heading}>Entry Information</Text>
          <FeeBoxes facts={f} tokens={tokens} />
          <View style={{ flexDirection: 'row', gap: 8, marginBottom: 6 }}>
            {entryWindow.map(([title, value]) => (
              <View key={title} style={{ flex: 1 }}>
                <Text style={label}>{title}</Text>
                <Text>{value}</Text>
              </View>
            ))}
          </View>
        </View>
        {entryRows.map(([title, value]) =>
          value ? (
            <View key={title} style={{ marginTop: 4 }}>
              <Text style={label}>{title}</Text>
              <Text style={body}>{value}</Text>
            </View>
          ) : null
        )}
      </View>

      {trials.length > 0 && (
        <View style={section}>
          {trials.map((trial, i) => {
            return (
              <Fragment key={i}>
                <View wrap={false}>
                  {i === 0 && <Text style={heading}>Trials and Judges</Text>}
                  <View style={{ flexDirection: 'row', gap: 8, paddingVertical: 5, ...hairline }}>
                    <Text
                      style={{
                        width: 18,
                        fontFamily: tokens.displayFont,
                        fontWeight: 800,
                        fontSize: 15,
                        color: tokens.accentColor,
                      }}
                    >
                      {i + 1}
                    </Text>
                    <View style={{ width: 150 }}>
                      <Text style={{ fontWeight: 700 }}>{trial.name}</Text>
                      <Text>
                        {inline(
                          trial.date,
                          trial.startTime,
                          trial.eventNumber && `Event ${trial.eventNumber}`
                        )}
                      </Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      {trial.judges.map((judge, ji) => (
                        <Text key={ji}>{judgeBlockText(judge, trial)}</Text>
                      ))}
                    </View>
                  </View>
                </View>
              </Fragment>
            );
          })}
        </View>
      )}

      {/* The heading travels with the first grid, so it is never left at a page foot. */}
      {trials
        .filter(trial => trial.judgeGrid)
        .map((trial, i) => (
          <View key={i} style={{ marginBottom: 10 }} wrap={false}>
            {i === 0 && <Text style={heading}>Judging Assignments</Text>}
            <Text style={{ fontWeight: 700, marginBottom: 2 }}>
              {trial.name} - {trial.date}
            </Text>
            <JudgeGridTable
              grid={trial.judgeGrid!}
              textStyle={body}
              borderColor={tokens.secondaryColor}
            />
          </View>
        ))}

      {/* MYK9-3485: a trial with a grid above lists no classes again; only its fees and waitlist. */}
      {classNotes.length > 0 && (
        <View style={section}>
          {classNotes.map(({ trial, labels }, i) => (
            <View key={i} style={{ marginBottom: 6 }} wrap={false}>
              {i === 0 && <Text style={heading}>Classes</Text>}
              <Text style={{ fontWeight: 700, marginBottom: 1 }}>
                {trial.name} — {trial.date}
              </Text>
              {labels ? text(labels) : null}
              {trial.classFees && text(trial.classFees)}
              {trial.waitlist && text(trial.waitlist)}
            </View>
          ))}
        </View>
      )}

      {pair(secretaryBlock, hoursBlock)}
      {pair(chairBlock, hospitalityBlock)}
      {pair(vetBlock, stayBlock)}

      {(f.officers.length > 0 || f.committee.length > 0) &&
        block(
          'Officials',
          <>
            {f.officers.map(o => (
              <Text key={`${o.title}-${o.name}`} style={body}>
                {o.title}: {o.name}
              </Text>
            ))}
            {f.committee.length > 0 && text(`Event Committee: ${f.committee.join(', ')}`)}
          </>
        )}

      {f.trialInformation.trim() && prose('About the Trial', f.trialInformation)}

      {(f.venue || f.venueExtras.length > 0) &&
        block(
          'Location',
          <>
            {f.venue ? text(f.venue) : null}
            {f.venueExtras.map(extra => (
              <View key={extra.title} style={{ marginTop: 3 }}>
                <Text style={label}>{extra.title}</Text>
                {extra.entries.map((e, i) => (
                  <Text key={i} style={body}>
                    {inline(e.name, e.detail)}
                  </Text>
                ))}
              </View>
            ))}
          </>,
          true
        )}

      {f.awardsDescription && prose('Awards', f.awardsDescription)}
      {f.additionalNotes && prose('Notices', f.additionalNotes)}

      {f.sportRules.map((rule, i) => (
        <View key={rule.label} style={{ marginBottom: 8 }} wrap={false}>
          {i === 0 && <Text style={heading}>Rules</Text>}
          <Text style={{ fontWeight: 700, marginBottom: 2 }}>{rule.label}</Text>
          {text(rule.text)}
        </View>
      ))}
    </Page>
  );
}
