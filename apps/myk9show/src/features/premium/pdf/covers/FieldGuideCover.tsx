import { Image, Page, Text, View } from '@react-pdf/renderer';
import type { CoverContext } from './coverContext';
import {
  coverDateBlock,
  coverFactRows,
  coverLogo,
  coverPhoto,
  coverTitleSize,
  trialCountLabel,
} from './coverFacts';
import { offeredColumns } from './offeredColumns';
import { getRegistrySportName } from '@/features/registries';
import { PdfContours, PdfLandscape, PdfParkEmblem } from '@/features/fieldGuide/pdf/parkArt';
import { PdfFooter } from '../PdfFooter';

const PAGE_WIDTH = 612;
const MAST_HEIGHT = 250;
const BAND_HEIGHT = 62;
const HEAD = { fontFamily: 'National Park', fontWeight: 800 } as const;
/** A title this long wraps to three lines and needs a shorter landscape under it. */
const LONG_TITLE = 48;
/** MYK9-3809: "9 & 10" wraps in the date box at full size, which pushes the cover onto a second page. */
const dayNumberSize = (days: string) => (days.length > 5 ? 34 : 44);

// ─── Field Guide ─────────────────────────────────────────────────────────────
//
// MYK9-3399: a park guide's cover like the public Field Guide page: the club's mark on a green
// masthead, the hills and scent dog (or the show's cover photo), then when, where and what.
// The ink-saving version drops the artwork and keeps only an uploaded logo.
export function renderFieldGuideCover(ctx: CoverContext) {
  const { t, data, facts, org } = ctx;
  const ink = ctx.inkSaver;
  const mastText = ink ? t.textColor : t.surfaceColor;
  const logo = coverLogo(ctx);
  const photo = coverPhoto(ctx);
  const date = coverDateBlock(data.show.startDate, data.show.endDate);
  const rows = coverFactRows(ctx).filter(row => row.label !== 'Enter' && row.label !== 'Dates');
  const longTitle = facts.showName.length > LONG_TITLE;
  const artHeight = longTitle ? 110 : 142;
  const offered = offeredColumns(data.trials);

  return (
    <Page
      size="LETTER"
      style={{
        backgroundColor: t.surfaceColor,
        fontFamily: t.bodyFont,
        fontSize: t.bodyFontSize,
        color: t.textColor,
        paddingBottom: BAND_HEIGHT,
      }}
    >
      <View
        style={{
          minHeight: MAST_HEIGHT,
          backgroundColor: ink ? t.surfaceColor : t.secondaryColor,
          alignItems: 'center',
          paddingHorizontal: 30,
          paddingVertical: 14,
          ...(ink ? { borderBottomWidth: 3, borderBottomColor: t.secondaryColor } : {}),
        }}
      >
        {!ink && <PdfContours width={PAGE_WIDTH} height={MAST_HEIGHT} />}
        {logo ? (
          <Image src={logo} style={{ width: 84, height: 84, objectFit: 'contain' }} />
        ) : (
          !ink && <PdfParkEmblem size={92} clubName={facts.club} />
        )}
        <Text style={{ ...HEAD, fontSize: 15, color: mastText, marginTop: 8, textAlign: 'center' }}>
          {facts.club}
        </Text>
        <Text
          style={{
            ...HEAD,
            fontSize: coverTitleSize(facts.showName, longTitle ? 28 : 39, PAGE_WIDTH - 60),
            lineHeight: 1.1,
            color: mastText,
            textAlign: 'center',
            marginTop: 5,
            marginBottom: 6,
          }}
        >
          {facts.showName}
        </Text>
        <Text style={{ fontSize: 12, fontWeight: 700, color: mastText, textAlign: 'center' }}>
          {['Official Premium List', `${org} ${getRegistrySportName(org)}`, trialCountLabel(ctx)]
            .filter(Boolean)
            .join(' · ')}
        </Text>
      </View>

      {!ink &&
        (photo ? (
          <Image src={photo} style={{ width: PAGE_WIDTH, height: artHeight, objectFit: 'cover' }} />
        ) : (
          <PdfLandscape width={PAGE_WIDTH} height={artHeight} />
        ))}

      <View style={{ flexDirection: 'row', gap: 16, paddingHorizontal: 30, paddingTop: 16 }}>
        <View
          style={{
            width: 150,
            backgroundColor: ink ? t.surfaceColor : t.secondaryColor,
            borderWidth: 1.5,
            borderColor: t.secondaryColor,
            borderRadius: 7,
            alignItems: 'center',
            justifyContent: 'center',
            padding: 10,
          }}
        >
          {date ? (
            <>
              <Text style={{ ...HEAD, fontSize: 16, color: mastText }}>{date.month}</Text>
              <Text
                style={{
                  ...HEAD,
                  fontSize: dayNumberSize(date.days),
                  lineHeight: 1.15,
                  color: mastText,
                }}
              >
                {date.days}
              </Text>
              <Text style={{ ...HEAD, fontSize: 16, color: mastText }}>{date.year}</Text>
            </>
          ) : (
            <Text
              style={{
                ...HEAD,
                fontSize: 16,
                lineHeight: 1.3,
                color: mastText,
                textAlign: 'center',
              }}
            >
              {facts.dateRange}
            </Text>
          )}
        </View>
        <View style={{ flex: 1 }}>
          {rows.map(row => (
            <View
              key={row.label}
              style={{
                flexDirection: 'row',
                gap: 8,
                paddingVertical: 8,
                borderBottomWidth: 0.75,
                borderBottomColor: t.secondaryColor,
              }}
            >
              <Text style={{ width: 48, fontSize: 10, fontWeight: 700, color: t.accentColor }}>
                {row.label === 'Place' ? 'Where' : row.label}
              </Text>
              <Text style={{ flex: 1, fontSize: 11 }}>{row.value}</Text>
            </View>
          ))}
        </View>
      </View>

      {offered.columns.length + offered.also.length > 0 && (
        <View style={{ paddingHorizontal: 30, paddingTop: 14 }}>
          <Text style={{ ...HEAD, fontSize: 16, color: t.secondaryColor, marginBottom: 4 }}>
            Classes offered
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 8 }}>
            {offered.columns.map(column => (
              <View
                key={column.element}
                style={{
                  width: 132,
                  borderBottomWidth: 0.75,
                  borderBottomColor: t.secondaryColor,
                  paddingBottom: 3,
                  marginBottom: 3,
                }}
              >
                <Text style={{ ...HEAD, fontSize: 13 }}>{column.element}</Text>
                {!offered.shared && <Text style={{ fontSize: 8.5 }}>{column.levels}</Text>}
              </View>
            ))}
          </View>
          {offered.shared && (
            <Text style={{ fontSize: 10, marginTop: 2 }}>{offered.shared} in every element.</Text>
          )}
          {offered.also.length > 0 && (
            <Text style={{ fontSize: 10, marginTop: 2 }}>
              Also offered: {offered.also.join(', ')}.
            </Text>
          )}
        </View>
      )}

      <View
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          height: BAND_HEIGHT,
          backgroundColor: ink ? t.surfaceColor : t.secondaryColor,
          borderTopWidth: ink ? 2 : 0,
          borderTopColor: t.secondaryColor,
          alignItems: 'center',
          paddingTop: 14,
        }}
      >
        <Text style={{ ...HEAD, fontSize: 12, color: mastText }}>Enter online at myk9show.com</Text>
      </View>
      <PdfFooter style={data.style} color={mastText} />
    </Page>
  );
}
