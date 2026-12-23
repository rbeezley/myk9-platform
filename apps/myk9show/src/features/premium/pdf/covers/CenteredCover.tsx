/**
 * MYK9-3400: the Monogram cover, matching the public Monogram page. A double frame, the club's
 * logo (or its initials in a double ring), the title, ruled dates and fees, and the classes.
 */
import { Image, Page, Text, View } from '@react-pdf/renderer';
import { getRegistry } from '@/features/registries';
import type { CoverContext } from './coverContext';
import { coverLogo, coverTitleSize } from './coverFacts';
import { PdfFooter } from '../PdfFooter';
import { MonogramMark, MonogramRule } from '../MonogramPdfParts';
import { buildMonogram } from '../../../monogram/utils/buildMonogram';

/** Elements in the order the trials list them, and every level offered. */
function offered(ctx: CoverContext) {
  const classes = ctx.data.trials.flatMap(trial => trial.classes);
  const unique = (values: string[]) => [...new Set(values.map(v => v.trim()).filter(Boolean))];
  return {
    elements: unique(classes.map(cls => cls.element)),
    levels: unique(classes.map(cls => cls.level)),
  };
}

export function renderCenteredCover(ctx: CoverContext) {
  const { t, data, facts, dateRange, club, venue } = ctx;
  const letters = buildMonogram(facts.clubName ?? facts.showName, 4);
  const logo = coverLogo(ctx);
  const { elements, levels } = offered(ctx);
  const { preEntry, dayOf } = facts.fees;
  const closes = facts.entry.closes ?? '';
  const trials = facts.trials.length;
  const classesDiffer = facts.trials.some(trial => trial.classFees);
  // Long names take more lines, so they step down in size and the cover closes up around them.
  const tight = facts.showName.length + (facts.clubName?.length ?? 0) > 100;
  const gap = tight ? 10 : 14;
  const display = { fontFamily: t.displayFont, fontWeight: 500 } as const;
  const label = { fontSize: 11, fontWeight: 700, color: t.secondaryColor } as const;
  const ruled = { borderTopWidth: 0.75, borderTopColor: t.textColor } as const;

  return (
    <Page
      size="LETTER"
      style={{
        backgroundColor: t.surfaceColor,
        paddingHorizontal: 26,
        paddingTop: 26,
        paddingBottom: 40,
        fontFamily: t.bodyFont,
      }}
    >
      <PdfFooter style={data.style} color={t.secondaryColor} />
      <View style={{ flex: 1, borderWidth: 0.75, borderColor: t.secondaryColor, padding: 4 }}>
        <View
          style={{
            flex: 1,
            borderWidth: 0.75,
            borderColor: t.textColor,
            paddingHorizontal: 42,
            paddingVertical: tight ? 16 : 24,
            alignItems: 'center',
          }}
        >
          {!logo && !ctx.inkSaver && (
            <Text
              style={{
                position: 'absolute',
                top: 90,
                left: 0,
                right: 0,
                textAlign: 'center',
                fontFamily: 'Italiana',
                fontSize: 280,
                lineHeight: 1,
                color: t.textColor,
                opacity: 0.035,
              }}
            >
              {letters.slice(0, 2)}
            </Text>
          )}
          {logo ? (
            <Image src={logo} style={{ width: 78, height: 78, objectFit: 'contain' }} />
          ) : (
            <MonogramMark letters={letters} size={78} color={t.accentColor} />
          )}
          <Text
            style={{
              ...display,
              fontStyle: 'italic',
              fontSize: 16,
              marginTop: 10,
              textAlign: 'center',
            }}
          >
            {club}
          </Text>
          <Text style={{ ...label, fontSize: 13, marginTop: 4 }}>Official Premium List</Text>
          <View style={{ width: '70%', marginTop: 12 }}>
            <MonogramRule color={t.secondaryColor} />
          </View>
          <Text
            style={{
              ...display,
              fontSize: coverTitleSize(facts.showName, tight ? 26 : 36, 440),
              lineHeight: 1.2,
              textAlign: 'center',
              marginTop: gap,
              marginBottom: 10,
            }}
          >
            {facts.showName}
          </Text>
          <Text style={{ ...display, fontStyle: 'italic', fontSize: 15, color: t.secondaryColor }}>
            {[
              getRegistry(data.org).licenseLanguage,
              trials > 0 ? `${trials} ${trials === 1 ? 'trial' : 'trials'}` : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>

          <View
            style={{
              ...ruled,
              borderBottomWidth: 0.75,
              borderBottomColor: t.textColor,
              width: '100%',
              alignItems: 'center',
              marginTop: gap,
              paddingVertical: tight ? 8 : 10,
            }}
          >
            <Text style={{ ...display, fontSize: 25, textAlign: 'center' }}>{dateRange}</Text>
            {venue !== '' && (
              <Text style={{ fontSize: 13, textAlign: 'center', marginTop: 4 }}>{venue}</Text>
            )}
          </View>

          <View style={{ flexDirection: 'row', width: '100%', marginTop: gap }}>
            {preEntry !== null && preEntry > 0 && (
              <View
                style={{
                  flex: 1,
                  alignItems: 'center',
                  borderRightWidth: closes ? 0.75 : 0,
                  borderRightColor: t.secondaryColor,
                }}
              >
                <Text style={label}>Entry fee</Text>
                <Text style={{ ...display, fontSize: 28 }}>${preEntry}</Text>
                <Text style={{ fontSize: 13 }}>
                  {classesDiffer ? 'some classes differ' : 'per dog, per class'}
                </Text>
                {dayOf !== null && dayOf !== preEntry && (
                  <Text style={{ fontSize: 11 }}>${dayOf} day of the trial</Text>
                )}
              </View>
            )}
            {closes !== '' && (
              <View style={{ flex: 1, alignItems: 'center', paddingHorizontal: 8 }}>
                <Text style={label}>Entries close</Text>
                <Text style={{ ...display, fontSize: 17, textAlign: 'center', marginTop: 8 }}>
                  {closes}
                </Text>
              </View>
            )}
          </View>

          {elements.length > 0 && (
            <View style={{ ...ruled, width: '100%', alignItems: 'center', marginTop: gap }}>
              <Text style={{ ...display, fontStyle: 'italic', fontSize: 16, marginTop: 8 }}>
                Classes offered
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', width: '100%' }}>
                {elements.map(element => (
                  <Text
                    key={element}
                    style={{ ...display, fontSize: 17, width: '50%', textAlign: 'center' }}
                  >
                    {element}
                  </Text>
                ))}
              </View>
              {levels.length > 0 && (
                <Text style={{ fontSize: 12, marginTop: 4, textAlign: 'center' }}>
                  {levels.join(', ')}
                </Text>
              )}
            </View>
          )}

          <View style={{ flexGrow: 1 }} />
          <View style={{ width: '100%' }}>
            <MonogramRule color={t.secondaryColor} />
          </View>
          <Text style={{ fontSize: 12, marginTop: 8 }}>Enter online at myk9show.com</Text>
        </View>
      </View>
    </Page>
  );
}
