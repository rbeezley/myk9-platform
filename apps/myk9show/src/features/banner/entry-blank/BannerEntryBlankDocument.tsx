// Ensure fonts are registered before this module is imported.
import '@/features/premium/pdf/pdfFonts';

import { Image, Text, View } from '@react-pdf/renderer';
import { PageMatchedEntryBlank } from '@/features/_shared/entry-blank/PageMatchedEntryBlank';
import type { EntryBlankProps } from '@/features/heritage/entry-blank/types';
import { bannerFlagInput, deriveBannerBrandColors } from '../hooks/useBannerBrandColor';

const DISPLAY = 'Inter Tight';

export interface BannerEntryBlankProps extends EntryBlankProps {
  /** Per-club flag color hex from show.brand_color. Defaults to deep teal
   *  when null/undefined via deriveBannerBrandColors. */
  brandColor?: string | null | undefined;
}

/** Banner entry blank: one Letter page under a band in the club's color (MYK9-3403). */
export function BannerEntryBlankDocument(props: BannerEntryBlankProps) {
  // `flag` for fills and rules, `flagText` for flag-colored text on paper
  // (MYK9-786): a light club flag is unreadable as text.
  const { flag, flagText, textOnFlag } = deriveBannerBrandColors(
    bannerFlagInput(props.accentColor, props.brandColor)
  );

  const header = (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        padding: '8px 12px',
        backgroundColor: flag,
        color: textOnFlag,
      }}
    >
      {props.logoUrl && (
        <Image
          src={props.logoUrl}
          style={{ width: 44, height: 44, objectFit: 'contain', backgroundColor: '#ffffff' }}
        />
      )}
      <View style={{ flex: 1 }}>
        <Text style={{ fontWeight: 700 }}>
          {props.clubName} · {props.licenseLanguage}
        </Text>
        <Text style={{ fontFamily: DISPLAY, fontWeight: 800, fontSize: 19 }}>
          {props.showTitle}
        </Text>
        <Text>{props.dateRange}</Text>
      </View>
      <Text
        style={{
          width: 80,
          textAlign: 'right',
          fontFamily: DISPLAY,
          fontWeight: 800,
          fontSize: 13,
          lineHeight: 1.15,
        }}
      >
        Official{'\n'}entry blank
      </Text>
    </View>
  );

  return (
    <PageMatchedEntryBlank
      {...props}
      header={header}
      classNote="Mark one level for each element entered"
      countedFees
      theme={{
        body: 'Inter',
        display: DISPLAY,
        accent: flagText,
        headingColor: flagText,
        headingWeight: 800,
        ruleColor: flag,
        ruleWidth: 1.5,
        panelStyle: { borderBottomWidth: 0.75, paddingBottom: 6 },
      }}
    />
  );
}
