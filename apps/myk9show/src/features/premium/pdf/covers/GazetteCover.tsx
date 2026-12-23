/**
 * MYK9-3402: the Gazette cover, set as the public Gazette page is: the club's masthead, the event as
 * the headline, a lead written from the show, the facts, then the trials and judges.
 */
import { Image, Page, Text, View } from '@react-pdf/renderer';
import { getRegistry, getRegistrySportName } from '@/features/registries';
import { gazetteLead, gazetteShortDates } from '@/features/gazette/lead';
import type { CoverContext } from './coverContext';
import { coverLogo, coverPhoto, coverTitleSize, offeredNames } from './coverFacts';
import { compareLevelsByProgression, isKnownLevel } from '../bodies/classOrder';
import { PdfFooter } from '../PdfFooter';

/** Past this many trials the cover names the judges in one line instead of a row per trial. */
const MAX_TRIAL_ROWS = 6;

export function renderGazetteCover(ctx: CoverContext) {
  const { t, data, facts, club, venue, org, inkSaver } = ctx;
  const logo = coverLogo(ctx);
  const photo = inkSaver ? null : coverPhoto(ctx);
  const offered = offeredNames(ctx);
  // As the public page does: a class with no element goes by its name (Detective).
  const elementsOf = (classes: (typeof data.trials)[number]['classes']) => [
    ...new Set(classes.map(cls => cls.element.trim() || cls.name?.trim() || '').filter(Boolean)),
  ];
  const elements = elementsOf(data.trials.flatMap(trial => trial.classes));
  // The registry's own ladder, so ASCA's Open and UKC's levels rank where they belong.
  const levels = [...offered.levels].sort((x, y) => compareLevelsByProgression(x, y, data.org));
  const ranked = levels.length > 1 && levels.every(level => isKnownLevel(level, data.org));
  const { preEntry, dayOf } = facts.fees;
  const { opens, closes } = facts.entry;
  const trials = facts.trials;
  const sport = `${org} ${getRegistrySportName(org)}`;
  const licence = getRegistry(data.org).licenseLanguage;
  const lead = gazetteLead({
    trialCount: trials.length,
    sport,
    startDate: data.show.startDate,
    endDate: data.show.endDate,
    elements,
    levelSpan: ranked ? `${levels[0]} to ${levels.at(-1)}` : '',
  });
  const dates = gazetteShortDates(data.show.startDate, data.show.endDate);
  // "Friday, March 5, 2027, 8:00 PM Central" sets as "Mar 5" over the rest.
  const close = closes?.match(/^\w+, (\w+) (\d+), (.+)$/);
  const judges = [...new Set(trials.flatMap(trial => trial.judges.map(judge => judge.name)))];
  const classesDiffer = trials.some(trial => trial.classFees);
  // Long names and a photo take room, so the cover closes up around them.
  const tight =
    !!photo ||
    trials.length > 4 ||
    elements.length > 5 ||
    facts.showName.length + club.length > 100;
  const gap = tight ? 8 : 16;
  const display = { fontFamily: t.displayFont, fontWeight: 800 } as const;
  const label = { fontSize: 10, fontWeight: 700, color: t.secondaryColor } as const;
  const heading = {
    ...display,
    fontSize: 14,
    borderBottomWidth: 0.75,
    paddingBottom: 2,
    marginBottom: 4,
  } as const;
  const doubleRule = <View style={{ height: 4, borderTopWidth: 2.25, borderBottomWidth: 0.75 }} />;
  const columns = [
    dates ? { label: 'Trial dates', value: dates.value, size: 20, detail: [dates.detail] } : null,
    preEntry !== null && preEntry > 0
      ? {
          label: 'Entry fee',
          value: `$${preEntry}`,
          size: 20,
          detail: [
            classesDiffer ? 'some classes differ' : 'per dog, per class',
            dayOf !== null && dayOf !== preEntry ? `$${dayOf} day of the trial` : '',
          ].filter(Boolean),
        }
      : null,
    closes
      ? {
          label: 'Entries close',
          value: close ? `${close[1]!.slice(0, 3)} ${close[2]}` : closes,
          size: close ? 20 : 13,
          detail: close ? [close[3]!] : [],
        }
      : null,
  ].filter(column => column !== null);

  return (
    <Page
      size="LETTER"
      style={{
        backgroundColor: t.surfaceColor,
        paddingHorizontal: 40,
        paddingTop: tight ? 24 : 34,
        paddingBottom: 40,
        fontFamily: t.bodyFont,
        fontSize: 11,
        color: t.textColor,
      }}
    >
      <PdfFooter style={data.style} color={t.secondaryColor} />
      <View
        style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 }}
      >
        {logo && <Image src={logo} style={{ width: 46, height: 46, objectFit: 'contain' }} />}
        <Text style={{ ...display, fontSize: 21, textAlign: 'center', maxWidth: 440 }}>{club}</Text>
      </View>
      <View style={{ marginTop: 8 }}>{doubleRule}</View>
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          paddingVertical: 3,
          borderBottomWidth: 0.75,
          fontWeight: 700,
          fontSize: 10,
        }}
      >
        <Text>{licence}</Text>
        <Text>{sport}</Text>
      </View>

      <Text style={{ ...label, fontSize: 13, textAlign: 'center', marginTop: gap }}>
        Official Premium List
      </Text>
      <Text
        style={{
          ...display,
          fontSize: coverTitleSize(facts.showName, tight ? 30 : 46, 500),
          lineHeight: 1.1,
          textAlign: 'center',
          marginTop: 4,
        }}
      >
        {facts.showName}
      </Text>
      {/* The initial is its own column: inside the paragraph it overlaps the next line. */}
      {lead !== '' && (
        <View style={{ flexDirection: 'row', gap: 4, marginTop: gap }}>
          <Text style={{ ...display, fontSize: 34, lineHeight: 1, color: t.secondaryColor }}>
            {lead[0]}
          </Text>
          <Text style={{ flex: 1, fontSize: 13, lineHeight: 1.45 }}>{lead.slice(1)}</Text>
        </View>
      )}
      {photo && (
        <Image
          src={photo}
          style={{ width: '100%', height: 90, objectFit: 'cover', marginTop: gap }}
        />
      )}

      {columns.length > 0 && (
        <View
          style={{
            flexDirection: 'row',
            marginTop: gap,
            paddingVertical: 8,
            borderTopWidth: 2.25,
            borderBottomWidth: 2.25,
          }}
        >
          {columns.map((column, index) => (
            <View
              key={column.label}
              style={{
                flex: 1,
                alignItems: 'center',
                paddingHorizontal: 6,
                borderLeftWidth: index === 0 ? 0 : 0.75,
              }}
            >
              <Text style={label}>{column.label}</Text>
              <Text
                style={{ ...display, fontSize: column.size, textAlign: 'center', marginTop: 3 }}
              >
                {column.value}
              </Text>
              {column.detail.map(line => (
                <Text key={line} style={{ fontSize: 10, textAlign: 'center' }}>
                  {line}
                </Text>
              ))}
            </View>
          ))}
        </View>
      )}

      {trials.length > 0 && (
        <View style={{ marginTop: gap }}>
          <Text style={heading}>Trials and judges</Text>
          {trials.length > MAX_TRIAL_ROWS ? (
            <Text style={{ fontSize: 10 }}>
              {trials.length} trials
              {judges.length > 0 ? ` · Judges: ${judges.join(', ')}` : ''}
            </Text>
          ) : (
            trials.map((trial, i) => (
              <View
                key={i}
                style={{
                  flexDirection: 'row',
                  gap: 8,
                  paddingVertical: 3,
                  borderBottomWidth: 0.5,
                  fontSize: 10,
                }}
              >
                <View style={{ flex: 0.9 }}>
                  <Text style={{ fontWeight: 700 }}>{trial.name}</Text>
                  <Text>{trial.date}</Text>
                </View>
                <Text style={{ flex: 1.5 }}>
                  {elementsOf(data.trials[i]?.classes ?? []).join(', ')}
                </Text>
                <Text style={{ flex: 1.8, textAlign: 'right', fontStyle: 'italic' }}>
                  {trial.judges.map(judge => judge.name).join(', ')}
                </Text>
              </View>
            ))
          )}
        </View>
      )}

      <View style={{ flexDirection: 'row', gap: 20, marginTop: gap }}>
        {elements.length > 0 && (
          <View style={{ flex: 1 }}>
            <Text style={heading}>Classes offered</Text>
            <Text style={{ fontWeight: 700 }}>{elements.join(', ')}</Text>
            {levels.length > 0 && <Text>{levels.join(', ')}</Text>}
          </View>
        )}
        {venue !== '' && (
          <View style={{ flex: 1 }}>
            <Text style={heading}>Venue</Text>
            <Text>{venue}</Text>
          </View>
        )}
      </View>

      <View style={{ flexGrow: 1 }} />
      {opens && <Text style={{ textAlign: 'center' }}>Entries open {opens}</Text>}
      <View style={{ marginTop: 6 }}>{doubleRule}</View>
      <Text style={{ textAlign: 'center', fontWeight: 700, fontSize: 12, marginTop: 4 }}>
        Enter online at myk9show.com
      </Text>
    </Page>
  );
}
