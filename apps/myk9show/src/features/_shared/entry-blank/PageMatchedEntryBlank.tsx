/**
 * MYK9-3369: the one-page entry blank Monogram, Heritage, Poster and Magazine share. Each style supplies its theme
 * and its own header; the form below it is the same, so it photocopies the same in both.
 */
import type { ReactNode } from 'react';
import { Document, Page, Text, View } from '@react-pdf/renderer';
import type { EntryBlankProps } from '@/features/heritage/entry-blank/types';
import { ClassGrid } from './ClassGrid';
import { LaterPageLabel } from './LaterPageLabel';
import { Box, Field, Section, type BlankTheme } from './primitives';

const PAYMENT_OPTIONS = [
  { key: 'check', label: 'Check to the club' },
  { key: 'money_order', label: 'Money order' },
  { key: 'online', label: 'Paid online' },
] as const;

const bold = { fontWeight: 700 } as const;

function FeeRow({ label, value }: { label: ReactNode; value?: string | null }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', minHeight: 17, gap: 8 }}>
      <Text style={{ flex: 1 }}>{label}</Text>
      <Text style={{ width: 70, textAlign: 'right', borderBottomWidth: 1, paddingBottom: 1 }}>
        {value ?? '$'}
      </Text>
    </View>
  );
}

/** A price with its own writing lines for how many and how much (MYK9-3401, MYK9-3496). */
function CountedFeeRow({ label }: { label: string }) {
  const space = { borderBottomWidth: 1, paddingBottom: 1 } as const;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', minHeight: 17, gap: 6 }}>
      <Text style={{ flex: 1 }}>{label}</Text>
      <Text>how many</Text>
      <Text style={{ ...space, width: 34 }}> </Text>
      <Text>=</Text>
      <Text style={{ ...space, width: 60 }}>$</Text>
    </View>
  );
}

function SignatureLine({ label, flex }: { label: string; flex: number }) {
  return (
    <View style={{ flex }}>
      <View style={{ borderBottomWidth: 1, height: 22 }} />
      <Text style={bold}>{label}</Text>
    </View>
  );
}

export function PageMatchedEntryBlank({
  theme,
  header,
  classNote = 'In each trial, mark the level',
  ...props
}: EntryBlankProps & {
  theme: BlankTheme;
  header: ReactNode;
  /** The instruction before the level letters. */
  classNote?: string;
}) {
  const { dog, owner, fees, mailTo } = props;
  const mailing = [mailTo.secretaryName, mailTo.poBox, mailTo.cityStateZip].filter(Boolean);
  return (
    <Document title={`Entry Blank: ${props.showTitle}`} author={props.clubName}>
      <Page
        size="LETTER"
        style={{
          paddingHorizontal: 30,
          paddingVertical: 18,
          fontFamily: theme.body,
          fontSize: 8.5,
          color: '#000000',
        }}
      >
        <LaterPageLabel {...props} />
        {header}

        <Section
          theme={theme}
          title="1. Particulars of the dog"
          note="All fields required · print in ink"
        >
          <View style={{ flexDirection: 'row' }}>
            <Field label="Registered name" value={dog.registeredName} width="66%" />
            <Field label="Call name" value={dog.callName} width="34%" />
          </View>
          <View style={{ flexDirection: 'row' }}>
            <Field
              label="Breed / variety"
              value={[dog.breed, dog.variety].filter(Boolean).join(' / ') || null}
              width="33%"
            />
            <Field label="Sex (M · F · S · N)" value={dog.sex} width="17%" />
            <Field label="Date of birth" value={dog.dateOfBirth} width="25%" />
            <Field
              label={`${props.registryId} reg. no.`}
              value={dog.registrationNumber}
              width="25%"
            />
          </View>
          <View style={{ flexDirection: 'row' }}>
            <Field label="Sire" value={dog.sire} width="38%" />
            <Field label="Dam" value={dog.dam} width="38%" />
            <Field label="Place of birth" value={dog.placeOfBirth} width="24%" />
          </View>
          <View style={{ flexDirection: 'row' }}>
            <Field label="Breeder" value={dog.breeder} width="50%" />
            <Field label="Actual owner(s)" value={dog.actualOwners} width="50%" />
          </View>
        </Section>

        <Section
          theme={theme}
          title="2. Classes entered"
          note={`${classNote}: ${props.classGrid.legend}`}
        >
          <ClassGrid theme={theme} grid={props.classGrid} />
        </Section>

        <Section theme={theme} title="3. Owner and handler">
          <View style={{ flexDirection: 'row' }}>
            <Field label="Owner name" value={owner.ownerName} width="50%" />
            <Field label="Handler, if not owner" value={owner.handlerName} width="50%" />
          </View>
          <View style={{ flexDirection: 'row' }}>
            <Field label="Address" value={owner.mailingAddress} width="55%" />
            <Field
              label="City, state, ZIP"
              value={[owner.city, owner.state, owner.zip].filter(Boolean).join(', ') || null}
              width="45%"
            />
          </View>
          <View style={{ flexDirection: 'row' }}>
            <Field label="Email" value={owner.email} width="50%" />
            <Field label="Phone" value={owner.telephone} width="25%" />
            <Field label="Junior handler age" value={owner.juniorHandlerAge} width="25%" />
          </View>
        </Section>

        <Section theme={theme} title="4. Fees tendered">
          <View style={{ flexDirection: 'row', gap: 22, marginTop: 3 }}>
            <View style={{ flex: 1 }}>
              {fees.entryFees.map(price => (
                <CountedFeeRow key={price} label={`Entry fee · ${price}`} />
              ))}
              <FeeRow label={`Junior handler · ${fees.juniorHandlerFee}`} />
              <FeeRow label={<Text style={bold}>Total enclosed</Text>} value={fees.totalAmount} />
            </View>
            <View style={{ width: 150, gap: 3 }}>
              <Text style={bold}>Payment</Text>
              {PAYMENT_OPTIONS.filter(
                option => mailTo.methods?.mail !== false || option.key === 'online'
              ).map(option => (
                <View key={option.key} style={{ flexDirection: 'row', gap: 4 }}>
                  <Box checked={fees.paymentMethod === option.key} />
                  <Text>{option.label}</Text>
                </View>
              ))}
              {mailTo.methods?.mail !== false && <Text>Check no. ________</Text>}
            </View>
          </View>
        </Section>

        <View wrap={false}>
          <Section theme={theme} title="5. Agreement and signature" note="Read before signing">
            <Text
              style={{
                marginTop: 4,
                paddingLeft: 7,
                borderLeftWidth: 2,
                borderLeftColor: theme.accent,
                fontSize: 7.5,
                lineHeight: 1.35,
              }}
            >
              {props.agreementText}
            </Text>
            <View style={{ flexDirection: 'row', gap: 14 }}>
              <SignatureLine label="Signature of owner or agent" flex={2} />
              <SignatureLine label="Date" flex={1} />
            </View>
          </Section>
        </View>

        <Section theme={theme} title="6. Where to send it">
          <View style={{ flexDirection: 'row', gap: 14, marginTop: 4, ...theme.panelStyle }}>
            {mailTo.methods?.mail !== false && (
              <View style={{ flex: 1 }}>
                <Text style={bold}>Mail with payment</Text>
                {mailing.map(line => (
                  <Text key={line}>{line}</Text>
                ))}
                {!mailTo.poBox && !mailTo.cityStateZip && (
                  <Text>See the premium list for the address</Text>
                )}
              </View>
            )}
            {mailTo.methods?.email !== false && (
              <View style={{ flex: 1 }}>
                <Text style={bold}>Email a PDF to</Text>
                <Text>{mailTo.email?.trim() || 'See the premium list for the address'}</Text>
                {mailTo.emailSubject && <Text>Subject: {mailTo.emailSubject}</Text>}
                <Text>Include payment confirmation</Text>
              </View>
            )}
            <View style={{ flex: 1 }}>
              <Text style={bold}>Entries close</Text>
              <Text>{props.closeDate ?? 'See the premium list'}</Text>
              {props.confirmationDate && <Text>Confirmations {props.confirmationDate}</Text>}
              {props.onlineEntryUrl && <Text>Online: {props.onlineEntryUrl}</Text>}
            </View>
          </View>
        </Section>
      </Page>
    </Document>
  );
}
