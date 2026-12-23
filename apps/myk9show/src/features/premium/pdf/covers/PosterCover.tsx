import { Image, Page, Path, Svg, Text, View } from '@react-pdf/renderer';
import type { CoverContext } from './coverContext';
import {
  coverDateBlock,
  coverFactRows,
  coverLogo,
  coverTitleSize,
  trialCountLabel,
} from './coverFacts';
import { getRegistrySportName } from '@/features/registries';
import { PdfFooter } from '../PdfFooter';

const PAPER = '#f1e4c6';
const WHITE = '#ffffff';
const RAY = '#e8c983';
const LABEL = { fontFamily: 'Oswald', fontWeight: 600 } as const;

const PANEL_W = 500;
const PANEL_H = 250;

/** Sun rays from the panel's center, as one path of thin wedges. */
function rays(): string {
  const cx = PANEL_W / 2;
  const cy = PANEL_H / 2;
  const reach = PANEL_W;
  const point = (deg: number) =>
    `${(cx + reach * Math.cos((deg * Math.PI) / 180)).toFixed(1)} ${(cy + reach * Math.sin((deg * Math.PI) / 180)).toFixed(1)}`;
  return Array.from(
    { length: 18 },
    (_, i) => `M${cx} ${cy}L${point(i * 20)}L${point(i * 20 + 10)}Z`
  ).join('');
}

// ─── Poster ──────────────────────────────────────────────────────────────────
//
// MYK9-3369: a framed bill like the public Poster page. The club's cover photo fills the middle
// when there is one; otherwise sun rays and the sanctioning body do.
export function renderPosterCover(ctx: CoverContext) {
  const { t, data, facts, org } = ctx;
  const sport = getRegistrySportName(org);
  const paper = ctx.inkSaver ? WHITE : PAPER;
  const logo = coverLogo(ctx);
  const photo = data.supplemental.coverImageUrl?.trim() || null;
  const count = trialCountLabel(ctx);
  const date = coverDateBlock(data.show.startDate, data.show.endDate);
  const rows = coverFactRows(ctx).filter(row => row.label !== 'Enter' && row.label !== 'Dates');

  return (
    <Page
      size="LETTER"
      // The bottom margin keeps the frame clear of the page footer.
      style={{ backgroundColor: paper, padding: 22, paddingBottom: 42, fontFamily: t.bodyFont }}
    >
      <PdfFooter style={data.style} color={t.secondaryColor} />
      <View
        wrap={false}
        style={{ flex: 1, borderWidth: 3, borderColor: t.secondaryColor, padding: 3 }}
      >
        <View
          style={{
            flex: 1,
            borderWidth: 4,
            borderColor: t.accentColor,
            paddingHorizontal: 28,
            paddingVertical: 24,
            alignItems: 'center',
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            {logo && <Image src={logo} style={{ width: 34, height: 34 }} />}
            <Text style={{ ...LABEL, fontSize: 12, color: t.secondaryColor }}>
              {facts.club} <Text style={{ color: t.accentColor }}>presents</Text>
            </Text>
          </View>
          <Text
            style={{
              fontFamily: t.displayFont,
              fontSize: coverTitleSize(facts.showName, 40, 480),
              lineHeight: 1.15,
              color: t.accentColor,
              textAlign: 'center',
              marginTop: 18,
            }}
          >
            {facts.showName}
          </Text>
          <View
            style={{
              backgroundColor: t.secondaryColor,
              paddingHorizontal: 22,
              paddingVertical: 6,
              marginTop: 12,
            }}
          >
            <Text style={{ ...LABEL, fontSize: 11, color: paper }}>
              {[`${org} ${sport}`, count].filter(Boolean).join(' · ')}
            </Text>
          </View>

          <View
            style={{
              width: PANEL_W,
              height: PANEL_H,
              marginTop: 18,
              borderWidth: 1.5,
              borderColor: t.secondaryColor,
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
            }}
          >
            {photo ? (
              <Image src={photo} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            ) : (
              <>
                {!ctx.inkSaver && (
                  <Svg
                    width={PANEL_W}
                    height={PANEL_H}
                    viewBox={`0 0 ${PANEL_W} ${PANEL_H}`}
                    style={{ position: 'absolute', top: 0, left: 0 }}
                  >
                    <Path d={rays()} fill={RAY} />
                  </Svg>
                )}
                <View
                  style={{
                    width: 150,
                    height: 150,
                    borderRadius: 75,
                    borderWidth: 4,
                    borderColor: t.accentColor,
                    backgroundColor: t.surfaceColor,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Text style={{ fontFamily: t.displayFont, fontSize: 24, color: t.accentColor }}>
                    {org}
                  </Text>
                  <Text style={{ ...LABEL, fontSize: 11, color: t.secondaryColor, marginTop: 4 }}>
                    {sport}
                  </Text>
                </View>
              </>
            )}
          </View>

          <View style={{ flexDirection: 'row', width: PANEL_W, marginTop: 14, gap: 10 }}>
            <View
              style={{
                width: 150,
                backgroundColor: t.accentColor,
                alignItems: 'center',
                justifyContent: 'center',
                padding: 10,
              }}
            >
              {date ? (
                <>
                  <Text style={{ ...LABEL, fontSize: 13, color: paper }}>{date.month}</Text>
                  <Text
                    style={{
                      fontFamily: t.displayFont,
                      fontSize: 30,
                      lineHeight: 1.2,
                      color: paper,
                    }}
                  >
                    {date.days}
                  </Text>
                  <Text style={{ ...LABEL, fontSize: 11, color: paper }}>{date.year}</Text>
                </>
              ) : (
                <Text
                  style={{
                    fontFamily: t.displayFont,
                    fontSize: 15,
                    lineHeight: 1.35,
                    color: paper,
                    textAlign: 'center',
                  }}
                >
                  {facts.dateRange}
                </Text>
              )}
            </View>
            <View
              style={{
                flex: 1,
                borderWidth: 1.5,
                borderColor: t.secondaryColor,
                backgroundColor: t.surfaceColor,
                paddingHorizontal: 12,
                paddingVertical: 4,
              }}
            >
              {rows.map(row => (
                <View key={row.label} style={{ flexDirection: 'row', paddingVertical: 4, gap: 8 }}>
                  <Text style={{ ...LABEL, fontSize: 9, width: 48, color: t.accentColor }}>
                    {row.label}
                  </Text>
                  <Text style={{ flex: 1, fontSize: 11, color: t.secondaryColor }}>
                    {row.value}
                  </Text>
                </View>
              ))}
            </View>
          </View>

          <View style={{ flexGrow: 1 }} />
          <View
            style={{
              width: PANEL_W,
              borderTopWidth: 1.5,
              borderBottomWidth: 1.5,
              borderColor: t.secondaryColor,
              paddingVertical: 7,
              alignItems: 'center',
            }}
          >
            <Text style={{ ...LABEL, fontSize: 10, color: t.secondaryColor }}>
              Official Premium List · Enter online at myK9Show.com
            </Text>
          </View>
        </View>
      </View>
    </Page>
  );
}
