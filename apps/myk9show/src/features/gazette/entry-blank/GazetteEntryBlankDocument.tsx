// Ensure fonts are registered before this module is imported.
import '@/features/premium/pdf/pdfFonts';

import { Image, Text, View } from '@react-pdf/renderer';
import { PageMatchedEntryBlank } from '@/features/_shared/entry-blank/PageMatchedEntryBlank';
import type { EntryBlankProps } from './types';

const DISPLAY = 'Playfair Display';
const BROWN = '#5e4330';

/** Gazette entry blank: one Letter page under a newspaper masthead (MYK9-3402). */
export function GazetteEntryBlankDocument(props: EntryBlankProps) {
  const trials = props.classGrid.rows.length;
  const header = (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        {props.logoUrl && (
          <Image src={props.logoUrl} style={{ width: 40, height: 40, objectFit: 'contain' }} />
        )}
        <View style={{ flex: 1 }}>
          <Text style={{ fontWeight: 700 }}>
            {props.clubName} · {props.licenseLanguage}
          </Text>
          <Text style={{ fontFamily: DISPLAY, fontWeight: 800, fontSize: 19 }}>
            {props.showTitle}
          </Text>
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
          Official{'\n'}Entry Blank
        </Text>
      </View>
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          marginTop: 4,
          paddingVertical: 2,
          borderTopWidth: 2,
          borderBottomWidth: 0.75,
          fontWeight: 700,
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
        body: 'Source Serif 4',
        display: DISPLAY,
        accent: BROWN,
        headingColor: BROWN,
        headingWeight: 800,
        ruleColor: '#000000',
        ruleWidth: 1.5,
        panelStyle: { borderTopWidth: 0.75, borderBottomWidth: 0.75, padding: 6 },
      }}
    />
  );
}
