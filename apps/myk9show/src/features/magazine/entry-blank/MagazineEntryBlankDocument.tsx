import '@/features/premium/pdf/pdfFonts';

import { Image, Text, View } from '@react-pdf/renderer';
import { PageMatchedEntryBlank } from '@/features/_shared/entry-blank/PageMatchedEntryBlank';
import type { EntryBlankProps } from '@/features/heritage/entry-blank/types';

const GREEN = '#17352c';
const RUST_DEEP = '#8f2c14';

/** Magazine entry blank: one Letter page with the public Magazine page's masthead (MYK9-3369). */
export function MagazineEntryBlankDocument(props: EntryBlankProps) {
  const header = (
    <View style={{ borderBottomWidth: 3, paddingBottom: 5 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        {props.logoUrl && <Image src={props.logoUrl} style={{ width: 40, height: 40 }} />}
        <View style={{ flex: 1 }}>
          <Text style={{ fontFamily: 'Fraunces', fontSize: 10.5, color: GREEN }}>
            {props.clubName}
          </Text>
          <Text style={{ fontFamily: 'Fraunces', fontSize: 18, color: GREEN, marginTop: 2 }}>
            {props.showTitle}
          </Text>
          <Text style={{ fontSize: 7.5 }}>{props.licenseLanguage} · One dog per blank</Text>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={{ fontWeight: 700, color: RUST_DEEP }}>Official entry blank</Text>
          <Text style={{ fontWeight: 700 }}>{props.dateRange}</Text>
        </View>
      </View>
    </View>
  );

  return (
    <PageMatchedEntryBlank
      {...props}
      header={header}
      theme={{
        body: 'Source Sans 3',
        display: 'Fraunces',
        accent: RUST_DEEP,
        headingColor: GREEN,
        ruleColor: '#000000',
        ruleWidth: 1.5,
        panelStyle: {
          borderTopWidth: 1,
          borderBottomWidth: 1,
          borderColor: GREEN,
          paddingVertical: 5,
        },
      }}
    />
  );
}
