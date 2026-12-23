/** MYK9-3400: the line above the first inside page: the club's mark, the show and the dates. */
import { Image, Text, View } from '@react-pdf/renderer';
import type { GeneratedPremium } from '../../../../types/premium-types';
import type { StyleTokens } from '../pdfStyles';
import type { PremiumFacts } from '../../premiumFacts';
import { buildMonogram } from '../../../monogram/utils/buildMonogram';
import { coverLogo } from '../covers/coverFacts';
import { MonogramMark } from '../MonogramPdfParts';

export function MonogramRunningHeader({
  data,
  facts,
  tokens,
}: {
  data: GeneratedPremium;
  facts: PremiumFacts;
  tokens: StyleTokens;
}) {
  const logo = coverLogo({ data });
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginBottom: 16,
        paddingBottom: 6,
        borderBottomWidth: 0.75,
        borderBottomColor: tokens.textColor,
      }}
    >
      {logo ? (
        <Image src={logo} style={{ width: 26, height: 26, objectFit: 'contain' }} />
      ) : (
        <MonogramMark
          letters={buildMonogram(facts.clubName ?? facts.showName, 4)}
          size={26}
          color={tokens.accentColor}
        />
      )}
      <Text style={{ flex: 1, fontFamily: tokens.displayFont, fontStyle: 'italic', fontSize: 11 }}>
        {facts.showName}
      </Text>
      <Text style={{ fontSize: 9 }}>Premium List · {facts.dateRange}</Text>
    </View>
  );
}
