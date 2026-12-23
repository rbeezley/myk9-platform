// Ensure fonts are registered before this module is imported.
import '@/features/premium/pdf/pdfFonts';

import { Image, Text, View } from '@react-pdf/renderer';
import { PageMatchedEntryBlank } from '@/features/_shared/entry-blank/PageMatchedEntryBlank';
import { HeritageCrestMark } from '@/features/premium/pdf/HeritagePdfParts';
import { heritageColors } from '../tokens';
import type { EntryBlankProps } from './types';

const DISPLAY = 'Cormorant Garamond';
const SIDE = 70;

/** Heritage entry blank: one Letter page under a double-framed letterhead (MYK9-3401). */
export function HeritageEntryBlankDocument(props: EntryBlankProps) {
  const header = (
    <View style={{ borderWidth: 0.75, padding: 2.5 }}>
      <View
        style={{
          borderWidth: 0.75,
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: 10,
          paddingVertical: 4,
        }}
      >
        <View style={{ width: SIDE }}>
          {props.logoUrl ? (
            <Image src={props.logoUrl} style={{ width: 40, height: 40, objectFit: 'contain' }} />
          ) : (
            <HeritageCrestMark clubName={props.clubName} size={40} color="#000000" />
          )}
        </View>
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Text style={{ fontStyle: 'italic', fontSize: 9.5, textAlign: 'center' }}>
            {props.clubName} · {props.licenseLanguage}
          </Text>
          <Text style={{ fontFamily: DISPLAY, fontWeight: 600, fontSize: 19, textAlign: 'center' }}>
            {props.showTitle}
          </Text>
          <Text style={{ fontSize: 9 }}>{props.dateRange}</Text>
        </View>
        <Text
          style={{
            width: SIDE,
            textAlign: 'right',
            fontFamily: DISPLAY,
            fontWeight: 600,
            fontSize: 13,
            lineHeight: 1.15,
            color: heritageColors.claret,
          }}
        >
          Official{'\n'}entry blank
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
        body: 'EB Garamond',
        display: DISPLAY,
        accent: heritageColors.claret,
        headingColor: heritageColors.claret,
        ruleColor: '#000000',
        ruleWidth: 0.75,
        panelStyle: { borderTopWidth: 0.75, borderBottomWidth: 0.75, padding: 6 },
      }}
    />
  );
}
