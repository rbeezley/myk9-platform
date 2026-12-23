import '@/features/premium/pdf/pdfFonts';

import { Image, Text, View } from '@react-pdf/renderer';
import { PageMatchedEntryBlank } from '@/features/_shared/entry-blank/PageMatchedEntryBlank';
import { MonogramMark } from '@/features/premium/pdf/MonogramPdfParts';
import type { EntryBlankProps } from '@/features/heritage/entry-blank/types';
import { monogramColors } from '../tokens';
import { buildMonogram } from '../utils/buildMonogram';

const DISPLAY = 'Bodoni Moda';
const SIDE = 82;

/** Monogram entry blank: one Letter page under the public Monogram page's lockup (MYK9-3400). */
export function MonogramEntryBlankDocument(props: EntryBlankProps) {
  const italic = { fontFamily: DISPLAY, fontStyle: 'italic' } as const;
  const header = (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        borderBottomWidth: 2,
        paddingBottom: 6,
      }}
    >
      <View style={{ width: SIDE }}>
        {props.logoUrl ? (
          <Image src={props.logoUrl} style={{ width: 42, height: 42, objectFit: 'contain' }} />
        ) : (
          <MonogramMark letters={buildMonogram(props.clubName, 4)} size={42} color="#000000" />
        )}
      </View>
      <View style={{ flex: 1, alignItems: 'center' }}>
        <Text style={{ ...italic, fontSize: 10.5, textAlign: 'center' }}>
          {props.clubName} · {props.registryId} License
        </Text>
        <Text style={{ fontFamily: DISPLAY, fontSize: 19, textAlign: 'center', marginTop: 2 }}>
          {props.showTitle}
        </Text>
        <Text style={{ fontSize: 8.5, marginTop: 2 }}>{props.dateRange} · One dog per blank</Text>
      </View>
      <View style={{ width: SIDE, alignItems: 'flex-end' }}>
        <Text style={{ ...italic, fontSize: 13 }}>Official</Text>
        <Text style={{ ...italic, fontSize: 13 }}>entry blank</Text>
      </View>
    </View>
  );

  return (
    <PageMatchedEntryBlank
      {...props}
      header={header}
      theme={{
        body: 'Crimson Pro',
        display: DISPLAY,
        accent: monogramColors.bronze,
        headingColor: '#000000',
        headingItalic: true,
        ruleColor: '#000000',
        ruleWidth: 0.75,
        panelStyle: { borderTopWidth: 0.75, borderBottomWidth: 0.75, paddingVertical: 5 },
      }}
    />
  );
}
