import '@/features/premium/pdf/pdfFonts';

import { Image, Text, View } from '@react-pdf/renderer';
import { PageMatchedEntryBlank } from '@/features/_shared/entry-blank/PageMatchedEntryBlank';
import type { EntryBlankProps } from '@/features/heritage/entry-blank/types';
import { PdfParkEmblem } from '../pdf/parkArt';
import { fieldGuideClubTheme, INK } from '../theme';

export type FieldGuideEntryBlankProps = EntryBlankProps;

const HEAD = { fontFamily: 'National Park', fontWeight: 800 } as const;

/** Field Guide entry blank: one Letter page, headed like the public Field Guide page (MYK9-3399). */
export function FieldGuideEntryBlankDocument(props: FieldGuideEntryBlankProps) {
  const club = fieldGuideClubTheme(props.accentColor);
  const header = (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        borderBottomWidth: 3,
        borderBottomColor: club.ink,
        paddingBottom: 4,
      }}
    >
      {props.logoUrl ? (
        <Image src={props.logoUrl} style={{ width: 46, height: 46, objectFit: 'contain' }} />
      ) : (
        <PdfParkEmblem
          size={50}
          clubName={props.clubName}
          color={club.fill}
          lettering={club.onFill}
        />
      )}
      <View style={{ flex: 1 }}>
        <Text style={{ ...HEAD, fontWeight: 700, fontSize: 10, color: INK }}>
          {props.clubName} · {props.licenseLanguage}
        </Text>
        <Text style={{ ...HEAD, fontSize: 19, lineHeight: 1.15, color: club.ink }}>
          {props.showTitle}
        </Text>
      </View>
      <View style={{ width: 140, alignItems: 'flex-end' }}>
        <Text style={{ ...HEAD, fontSize: 12.5, color: club.ink }}>Official entry blank</Text>
        <Text style={{ fontWeight: 700, textAlign: 'right' }}>{props.dateRange}</Text>
        <Text>One dog per blank</Text>
      </View>
    </View>
  );

  return (
    <PageMatchedEntryBlank
      {...props}
      header={header}
      theme={{
        body: 'Public Sans',
        display: 'National Park',
        accent: club.ink,
        headingColor: club.ink,
        ruleColor: club.ink,
        ruleWidth: 1.5,
        panelStyle: { borderWidth: 1.5, borderColor: club.ink, borderRadius: 6, padding: 6 },
      }}
    />
  );
}
