import '@/features/premium/pdf/pdfFonts';

import { Image, Text, View } from '@react-pdf/renderer';
import { PageMatchedEntryBlank } from '@/features/_shared/entry-blank/PageMatchedEntryBlank';
import { clubTheme } from '@/features/_shared/landing/clubTheme';
import type { EntryBlankProps } from '@/features/heritage/entry-blank/types';
import { DEFAULT_CLUB_COLOR } from '../landing/pageTheme';

export type PosterEntryBlankProps = EntryBlankProps;

const NAVY = '#1d2b3a';
const LABEL = { fontFamily: 'Oswald', fontSize: 9 } as const;

/** Poster entry blank: one Letter page, framed like the public Poster page (MYK9-3369). */
export function PosterEntryBlankDocument(props: PosterEntryBlankProps) {
  const club = clubTheme(props.accentColor, DEFAULT_CLUB_COLOR, '#ffffff');
  const header = (
    <View style={{ borderWidth: 2.5, borderColor: NAVY, padding: 2 }}>
      <View
        style={{
          borderWidth: 1,
          borderColor: NAVY,
          paddingHorizontal: 12,
          paddingVertical: 4,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
        }}
      >
        {props.logoUrl && <Image src={props.logoUrl} style={{ width: 36, height: 36 }} />}
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Text style={LABEL}>
            {props.clubName} <Text style={{ color: club.ink }}>presents</Text>
          </Text>
          <Text
            style={{
              fontFamily: 'Alfa Slab One',
              fontSize: 18,
              color: club.ink,
              textAlign: 'center',
              marginVertical: 1,
            }}
          >
            {props.showTitle}
          </Text>
          <Text style={LABEL}>
            {props.dateRange} · {props.classGrid.rows.length}{' '}
            {props.classGrid.rows.length === 1 ? 'trial' : 'trials'}
          </Text>
        </View>
        <View style={{ borderWidth: 1.5, borderColor: NAVY, padding: 5, alignItems: 'center' }}>
          <Text style={{ ...LABEL, fontSize: 8 }}>Official</Text>
          <Text style={{ ...LABEL, fontSize: 12 }}>Entry Blank</Text>
          <Text style={{ ...LABEL, fontSize: 7 }}>{props.registryId}</Text>
        </View>
      </View>
      <Text style={{ textAlign: 'center', fontSize: 7, paddingTop: 1 }}>
        {props.licenseLanguage} · One dog per blank
      </Text>
    </View>
  );

  return (
    <PageMatchedEntryBlank
      {...props}
      header={header}
      theme={{
        body: 'Libre Franklin',
        display: 'Alfa Slab One',
        accent: club.ink,
        headingColor: club.ink,
        ruleColor: NAVY,
        ruleWidth: 2,
        panelStyle: { borderWidth: 1.5, borderColor: NAVY, padding: 6 },
      }}
    />
  );
}
