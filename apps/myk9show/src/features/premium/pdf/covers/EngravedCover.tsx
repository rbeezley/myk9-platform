/**
 * MYK9-3401: the Heritage cover, matching the public Heritage page. A double frame, the club's
 * logo (or a crest of its initials), the title, dates, fee and closing date in three columns,
 * and the classes.
 */
import { Image, Page, Text, View } from '@react-pdf/renderer';
import { getRegistry } from '@/features/registries';
import type { CoverContext } from './coverContext';
import { coverLogo, coverTitleSize, offeredNames } from './coverFacts';
import { PdfFooter } from '../PdfFooter';
import { HeritageCrestMark, HeritageRule } from '../HeritagePdfParts';

export function renderEngravedCover(ctx: CoverContext) {
  const { t, data, facts, dateRange, club, venue } = ctx;
  const logo = coverLogo(ctx);
  const claret = t.accentDeep ?? t.accentColor;
  const { elements, levels } = offeredNames(ctx);
  const { preEntry, dayOf } = facts.fees;
  const { opens, closes } = facts.entry;
  const trials = facts.trials.length;
  const classesDiffer = facts.trials.some(trial => trial.classFees);
  // Long names take more lines, so they step down in size and the cover closes up around them.
  const tight = facts.showName.length + (facts.clubName?.length ?? 0) > 100;
  const gap = tight ? 10 : 18;
  const display = { fontFamily: t.displayFont, fontWeight: 600 } as const;
  const label = { fontSize: 11, fontWeight: 700, color: claret } as const;
  const rule = (
    <View style={{ width: '70%', marginTop: gap }}>
      <HeritageRule color={t.secondaryColor} accent={claret} />
    </View>
  );
  const columns = [
    dateRange ? { label: 'Trial dates', value: dateRange, size: 19, detail: [] } : null,
    preEntry !== null && preEntry > 0
      ? {
          label: 'Entry fee',
          value: `$${preEntry}`,
          size: 26,
          detail: [
            classesDiffer ? 'some classes differ' : 'per dog, per class',
            dayOf !== null && dayOf !== preEntry ? `$${dayOf} day of the trial` : '',
          ].filter(Boolean),
        }
      : null,
    closes ? { label: 'Entries close', value: closes, size: 15, detail: [] } : null,
  ].filter(column => column !== null);

  return (
    <Page
      size="LETTER"
      style={{
        backgroundColor: t.surfaceColor,
        paddingHorizontal: 26,
        paddingTop: 26,
        paddingBottom: 40,
        fontFamily: t.bodyFont,
        color: t.textColor,
      }}
    >
      <PdfFooter style={data.style} color={t.secondaryColor} />
      <View style={{ flex: 1, borderWidth: 0.75, borderColor: t.accentColor, padding: 4 }}>
        <View
          style={{
            flex: 1,
            borderWidth: 0.75,
            borderColor: t.accentColor,
            paddingHorizontal: 38,
            paddingVertical: tight ? 16 : 26,
            alignItems: 'center',
          }}
        >
          {logo ? (
            <Image src={logo} style={{ width: 84, height: 84, objectFit: 'contain' }} />
          ) : (
            <HeritageCrestMark clubName={club} size={84} color={claret} />
          )}
          <Text style={{ ...display, fontSize: 17, marginTop: 8, textAlign: 'center' }}>
            {club}
          </Text>
          <Text style={{ ...label, fontSize: 13, marginTop: 3 }}>Official Premium List</Text>
          {rule}
          <Text
            style={{
              ...display,
              fontSize: coverTitleSize(facts.showName, tight ? 30 : 44, 430),
              lineHeight: 1.15,
              textAlign: 'center',
              marginTop: gap,
              marginBottom: 8,
            }}
          >
            {facts.showName}
          </Text>
          <Text
            style={{
              fontStyle: 'italic',
              fontSize: 14,
              color: t.secondaryColor,
              textAlign: 'center',
            }}
          >
            {[
              getRegistry(data.org).licenseLanguage,
              trials > 0 ? `${trials} ${trials === 1 ? 'trial' : 'trials'}` : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>

          {columns.length > 0 && (
            <View
              style={{
                flexDirection: 'row',
                width: '100%',
                marginTop: gap,
                paddingVertical: 10,
                borderTopWidth: 0.75,
                borderTopColor: t.accentColor,
                borderBottomWidth: 0.75,
                borderBottomColor: t.accentColor,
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
                    borderLeftColor: t.secondaryColor,
                  }}
                >
                  <Text style={label}>{column.label}</Text>
                  <Text
                    style={{
                      ...display,
                      fontSize: column.size,
                      textAlign: 'center',
                      marginTop: 4,
                    }}
                  >
                    {column.value}
                  </Text>
                  {column.detail.map(line => (
                    <Text key={line} style={{ fontSize: 11, textAlign: 'center' }}>
                      {line}
                    </Text>
                  ))}
                </View>
              ))}
            </View>
          )}

          {elements.length > 0 && (
            <View style={{ width: '100%', alignItems: 'center' }}>
              {rule}
              <Text style={{ ...display, fontSize: 18, textAlign: 'center', marginTop: 10 }}>
                {elements.join(' · ')}
              </Text>
              {levels.length > 0 && (
                <Text style={{ fontSize: 12, textAlign: 'center' }}>{levels.join(', ')}</Text>
              )}
            </View>
          )}

          <View style={{ flexGrow: 1 }} />
          <View style={{ width: '70%', marginBottom: 8 }}>
            <HeritageRule color={t.secondaryColor} accent={claret} />
          </View>
          {opens && <Text style={{ fontSize: 12 }}>Entries open {opens}</Text>}
          <Text style={{ fontSize: 12, fontWeight: 700, marginTop: 3 }}>
            Enter online at myk9show.com
          </Text>
          {venue !== '' && (
            <Text style={{ fontSize: 12, textAlign: 'center', marginTop: 3 }}>{venue}</Text>
          )}
        </View>
      </View>
    </Page>
  );
}
