import '@/features/premium/pdf/pdfFonts';

import { LaterPageLabel } from '@/features/_shared/entry-blank/LaterPageLabel';
import { Document, Page, Text, View } from '@react-pdf/renderer';
import type { EntryBlankProps } from '@/features/heritage/entry-blank/types';
import { deriveBannerBrandColors } from '../hooks/useBannerBrandColor';
import { AgreementSection } from './sections/AgreementSection';
import { ClassesEnteredSection } from './sections/ClassesEnteredSection';
import { DogParticularsSection } from './sections/DogParticularsSection';
import { EntryBlankHeader } from './sections/EntryBlankHeader';
import { FeesSection } from './sections/FeesSection';
import { MailToPanel } from './sections/MailToPanel';
import { BODY, INK, MUTE, PAPER } from './sections/pdfPrimitives';
import { OwnerHandlerSection } from './sections/OwnerHandlerSection';

export interface BannerEntryBlankProps extends EntryBlankProps {
  /** Per-club flag color hex from show.brand_color. Defaults to deep teal
   *  when null/undefined via deriveBannerBrandColors. */
  brandColor?: string | null | undefined;
}

export function BannerEntryBlankDocument(props: BannerEntryBlankProps) {
  const pad = 38;
  // `flag` for borders and rules, `flagText` for flag-coloured text on paper
  // (MYK9-786): a light club flag is unreadable as text.
  const { flag, flagText, textOnFlag } = deriveBannerBrandColors(props.brandColor);

  return (
    <Document title={`Entry Blank — ${props.showTitle}`} author={props.clubName}>
      <Page
        size="LETTER"
        style={{
          backgroundColor: PAPER,
          paddingHorizontal: pad,
          paddingVertical: pad,
          fontFamily: BODY,
          fontSize: 10,
          color: INK,
        }}
      >
        <LaterPageLabel {...props} />
        <View style={{ flex: 1, paddingHorizontal: 8, paddingVertical: 6 }}>
          <EntryBlankHeader
            clubName={props.clubName}
            showTitle={props.showTitle}
            licenseLanguage={props.licenseLanguage}
            dateRange={props.dateRange}
            entryCloseIso={props.entryCloseIso}
            flag={flag}
            textOnFlag={textOnFlag}
          />

          <DogParticularsSection dog={props.dog} flag={flag} flagText={flagText} />
          <ClassesEnteredSection
            trials={props.trials}
            levelCells={props.levelCells}
            flag={flag}
            flagText={flagText}
          />
          <OwnerHandlerSection owner={props.owner} flag={flag} flagText={flagText} />
          <FeesSection fees={props.fees} flag={flag} flagText={flagText} />
          <AgreementSection agreementText={props.agreementText} flag={flag} flagText={flagText} />
          <MailToPanel mailTo={props.mailTo} flag={flag} flagText={flagText} />

          {props.closeDate && (
            <Text
              style={{
                fontFamily: BODY,
                fontSize: 8,
                color: MUTE,
                textAlign: 'center',
                marginTop: 10,
              }}
            >
              Entries must be received by{' '}
              <Text style={{ color: INK, fontWeight: 500 }}>{props.closeDate}</Text>
              {props.confirmationDate ? `. Confirmations posted ${props.confirmationDate}.` : '.'}
              {props.onlineEntryUrl ? ` Online entry available at ${props.onlineEntryUrl}` : ''}
            </Text>
          )}
        </View>
      </Page>
    </Document>
  );
}
