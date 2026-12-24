// Ensure fonts are registered before this module is imported.
import '@/features/premium/pdf/pdfFonts';

import { Image, Text, View } from '@react-pdf/renderer';
import { PageMatchedEntryBlank } from '@/features/_shared/entry-blank/PageMatchedEntryBlank';
import type { EntryBlankProps } from '@/features/heritage/entry-blank/types';

const DISPLAY = 'Inter Tight';
const MONO = 'IBM Plex Mono';
const TERRACOTTA = '#a4482a';
const TERRACOTTA_RULE = '#c96442';

/** Headline entry blank: one Letter page under the show's name set as a headline (MYK9-3404). */
export function HeadlineEntryBlankDocument(props: EntryBlankProps) {
  const trials = props.classGrid.rows.length;
  const header = (
    <View>
      <View style={{ height: 6, backgroundColor: TERRACOTTA_RULE, marginBottom: 7 }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        {props.logoUrl && (
          <Image src={props.logoUrl} style={{ width: 40, height: 40, objectFit: 'contain' }} />
        )}
        <View style={{ flex: 1 }}>
          <Text style={{ fontFamily: MONO, fontSize: 8 }}>
            {props.clubName} · {props.licenseLanguage}
          </Text>
          <Text style={{ fontFamily: DISPLAY, fontWeight: 700, fontSize: 19 }}>
            {props.showTitle}
            <Text style={{ color: TERRACOTTA_RULE }}>.</Text>
          </Text>
        </View>
        <Text
          style={{
            width: 80,
            textAlign: 'right',
            fontFamily: DISPLAY,
            fontWeight: 700,
            fontSize: 12,
            lineHeight: 1.15,
          }}
        >
          Official{'\n'}entry blank
        </Text>
      </View>
      <View style={{ height: 3, marginTop: 4, borderTopWidth: 1.5, borderBottomWidth: 0.5 }} />
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          paddingVertical: 2,
          borderBottomWidth: 0.75,
          fontFamily: MONO,
          fontSize: 8,
        }}
      >
        <Text>{props.dateRange}</Text>
        <Text>
          {trials} {trials === 1 ? 'trial' : 'trials'}
        </Text>
      </View>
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
        accent: TERRACOTTA,
        headingColor: TERRACOTTA,
        headingWeight: 700,
        ruleColor: '#141413',
        ruleWidth: 0.75,
        panelStyle: { borderBottomWidth: 0.75, paddingBottom: 6 },
      }}
    />
  );
}
