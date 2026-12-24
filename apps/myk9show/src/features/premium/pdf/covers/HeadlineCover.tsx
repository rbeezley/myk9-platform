/**
 * MYK9-3404: the Headline cover, set as the public Headline page is: the club, the show's name as
 * the headline, one sentence on what is offered, the facts, then the trials and judges.
 */
import { Image, Page, Text, View } from '@react-pdf/renderer';
import { getRegistry, getRegistrySportName } from '@/features/registries';
import { gazetteShortDates } from '@/features/gazette/lead';
import type { CoverContext } from './coverContext';
import { coverLogo, coverPhoto, coverTitleSize, offeredNames } from './coverFacts';
import { compareLevelsByProgression, isKnownLevel } from '../bodies/classOrder';
import { PdfFooter } from '../PdfFooter';

/** Past this many trials the cover names the judges in one line instead of a row per trial. */
const MAX_TRIAL_ROWS = 6;
const RULE = '#c96442';
const COUNTS = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];

export function renderHeadlineCover(ctx: CoverContext) {
  const { t, data, facts, club, venue, org, inkSaver } = ctx;
  const rule = inkSaver ? t.accentColor : RULE;
  const hair = inkSaver ? '#cccccc' : '#d8d5c8';
  const logo = coverLogo(ctx);
  const photo = inkSaver ? null : coverPhoto(ctx);
  // As the public page does: a class with no element goes by its name (Detective).
  const elementsOf = (classes: (typeof data.trials)[number]['classes']) => [
    ...new Set(classes.map(cls => cls.element.trim() || cls.name?.trim() || '').filter(Boolean)),
  ];
  const elements = elementsOf(data.trials.flatMap(trial => trial.classes));
  // The registry's own ladder, so ASCA's Open and UKC's levels rank where they belong.
  const levels = [...offeredNames(ctx).levels].sort((x, y) =>
    compareLevelsByProgression(x, y, data.org)
  );
  const span =
    levels.length > 1 && levels.every(level => isKnownLevel(level, data.org))
      ? `${levels[0]} to ${levels.at(-1)}`
      : levels.join(', ');
  const { preEntry, dayOf } = facts.fees;
  const { opens, closes } = facts.entry;
  const trials = facts.trials;
  const count = trials.length;
  const summary = count
    ? [
        `${COUNTS[count] ?? count} ${count === 1 ? 'trial' : 'trials'}`,
        elements.length > 0 && `, with ${elements.join(', ')} classes`,
        elements.length > 0 && span && `, ${span}`,
      ]
        .filter(Boolean)
        .join('') + '.'
    : '';
  const kicker = [
    getRegistry(data.org).licenseLanguage,
    getRegistrySportName(org),
    count ? `${count} ${count === 1 ? 'trial' : 'trials'}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const dates = gazetteShortDates(data.show.startDate, data.show.endDate);
  const judges = [...new Set(trials.flatMap(trial => trial.judges.map(judge => judge.name)))];
  const classesDiffer = trials.some(trial => trial.classFees);
  // Long names and a photo take room, so the cover closes up around them.
  const tight =
    !!photo || count > 4 || elements.length > 5 || facts.showName.length + club.length > 100;
  const gap = tight ? 9 : 18;
  const display = { fontFamily: t.displayFont, fontWeight: 700 } as const;
  const label = {
    fontFamily: 'IBM Plex Mono',
    fontWeight: 700,
    fontSize: 8,
    color: t.secondaryColor,
  } as const;
  const doubleRule = <View style={{ height: 3, borderTopWidth: 1.5, borderBottomWidth: 0.5 }} />;
  const columns = [
    dates ? { label: 'Trial dates', value: dates.value, detail: [dates.detail] } : null,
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
    venue ? { label: 'Venue', value: venue, detail: [] as string[] } : null,
  ].filter(column => column !== null);

  return (
    <Page
      size="LETTER"
      style={{
        backgroundColor: t.surfaceColor,
        paddingHorizontal: 40,
        paddingTop: tight ? 26 : 38,
        paddingBottom: 40,
        fontFamily: t.bodyFont,
        fontSize: 10,
        color: t.textColor,
      }}
    >
      <PdfFooter style={data.style} color={t.secondaryColor} />
      <View
        fixed
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: 8,
          backgroundColor: rule,
        }}
      />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        {logo && <Image src={logo} style={{ width: 44, height: 44, objectFit: 'contain' }} />}
        <Text style={{ ...display, fontSize: 17, flex: 1 }}>{club}</Text>
        <Text style={label}>Official Premium List</Text>
      </View>
      <View style={{ marginTop: 10 }}>{doubleRule}</View>

      <Text style={{ ...label, marginTop: gap }}>{kicker}</Text>
      <Text
        style={{
          ...display,
          fontSize: coverTitleSize(facts.showName, tight ? 34 : 54, 500),
          lineHeight: 1.05,
          marginTop: 6,
        }}
      >
        {facts.showName}
        <Text style={{ color: rule }}>.</Text>
      </Text>
      {summary !== '' && (
        <Text style={{ fontSize: 13, lineHeight: 1.45, marginTop: 8 }}>{summary}</Text>
      )}
      {photo && (
        <Image
          src={photo}
          style={{ width: '100%', height: 90, objectFit: 'cover', marginTop: gap }}
        />
      )}

      <View
        style={{ marginTop: gap, paddingVertical: 9, borderTopWidth: 1.5, borderBottomWidth: 1.5 }}
      >
        {columns.length > 0 && (
          <View style={{ flexDirection: 'row' }}>
            {columns.map((column, index) => (
              <View
                key={column.label}
                style={{
                  flex: 1,
                  paddingHorizontal: 8,
                  borderLeftWidth: index === 0 ? 0 : 0.5,
                  borderLeftColor: hair,
                }}
              >
                <Text style={label}>{column.label}</Text>
                <Text
                  style={{ ...display, fontSize: column.value.length > 16 ? 14 : 22, marginTop: 3 }}
                >
                  {column.value}
                </Text>
                {column.detail.map(line => (
                  <Text key={line} style={{ fontSize: 9 }}>
                    {line}
                  </Text>
                ))}
              </View>
            ))}
          </View>
        )}
        {(opens || closes) && (
          <View style={{ flexDirection: 'row', marginTop: 8 }}>
            {[
              ['Entries open', opens],
              ['Entries close', closes],
            ]
              .filter((row): row is [string, string] => !!row[1])
              .map(([name, value]) => (
                <View key={name} style={{ flex: 1, paddingHorizontal: 8 }}>
                  <Text style={label}>{name}</Text>
                  <Text style={{ fontWeight: 700, marginTop: 2 }}>{value}</Text>
                </View>
              ))}
          </View>
        )}
      </View>

      {count > 0 && (
        <View style={{ marginTop: gap }}>
          <Text style={{ ...display, fontSize: 14, marginBottom: 3 }}>Trials and judges</Text>
          {doubleRule}
          {count > MAX_TRIAL_ROWS ? (
            <Text style={{ marginTop: 4 }}>
              {count} trials
              {judges.length > 0 ? ` · Judges: ${judges.join(', ')}` : ''}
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
                  borderBottomColor: hair,
                }}
              >
                <View style={{ flex: 1.1 }}>
                  <Text style={{ fontWeight: 700 }}>{trial.name}</Text>
                  <Text>{trial.date}</Text>
                </View>
                <Text style={{ flex: 1.5 }}>
                  {elementsOf(data.trials[i]?.classes ?? []).join(', ')}
                </Text>
                <Text style={{ flex: 1.3, textAlign: 'right' }}>
                  {trial.judges.map(judge => judge.name).join(', ')}
                </Text>
              </View>
            ))
          )}
        </View>
      )}
      {!tight && facts.showHours.trim() !== '' && facts.showHours.length < 200 && (
        <Text style={{ marginTop: gap }}>{facts.showHours}</Text>
      )}

      <View style={{ flexGrow: 1 }} />
      {doubleRule}
      <Text style={{ fontWeight: 700, fontSize: 12, marginTop: 6 }}>
        Enter online at myk9show.com
      </Text>
    </Page>
  );
}
