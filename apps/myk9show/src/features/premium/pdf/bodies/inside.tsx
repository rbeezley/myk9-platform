/** MYK9-3369: the pieces the Poster and Magazine inside pages share with their covers' look. */
import { Text, View } from '@react-pdf/renderer';
import type { StyleTokens } from '../pdfStyles';
import type { PremiumFacts } from '../../premiumFacts';

/** The line above the first inside page: the show on the left, the dates on the right. */
export function RunningHeader({
  facts,
  tokens,
  band,
  ruleWidth = 2,
}: {
  facts: PremiumFacts;
  tokens: StyleTokens;
  /** A solid band (Poster, Banner) rather than a ruled line (Magazine). */
  band?: boolean | { fill: string; text: string };
  ruleWidth?: number;
}) {
  const bandColors = typeof band === 'object' ? band : null;
  const color = bandColors?.text ?? (band ? tokens.surfaceColor : tokens.accentColor);
  const textStyle = { fontFamily: tokens.displayFont, fontSize: 9, color };
  return (
    <View
      style={{
        flexDirection: 'row',
        justifyContent: 'space-between',
        gap: 12,
        marginBottom: 20,
        ...(band
          ? {
              backgroundColor: bandColors?.fill ?? tokens.secondaryColor,
              paddingHorizontal: 10,
              paddingVertical: 7,
            }
          : {
              borderBottomWidth: ruleWidth,
              borderBottomColor: tokens.accentColor,
              paddingBottom: 6,
            }),
      }}
    >
      <Text style={{ ...textStyle, flex: 1 }}>{facts.showName}</Text>
      <Text style={textStyle}>Premium List · {facts.dateRange}</Text>
    </View>
  );
}

/** Pre-entry, day-of and accepted payment, boxed. */
export function FeeBoxes({
  facts,
  tokens,
  inkSaver = false,
  fill,
}: {
  facts: PremiumFacts;
  tokens: StyleTokens;
  inkSaver?: boolean;
  /** Banner's box fill; white when printing friendly. */
  fill?: string | undefined;
}) {
  const { preEntry, dayOf, paymentMethods } = facts.fees;
  const fees = [
    { label: 'Pre-entry fee', amount: preEntry },
    ...(dayOf !== null ? [{ label: 'Day-of fee', amount: dayOf }] : []),
  ];
  // MYK9-3400/3401: Monogram, Heritage and Gazette rule their boxes above and below only.
  const monogram = facts.style === 'monogram';
  // Gazette (MYK9-3402) and Headline (MYK9-3404) label and rule them as Heritage does.
  const heritage = ['heritage', 'gazette', 'headline'].includes(facts.style);
  // Headline shades its boxes and tops them with a heavy ink rule, set flush left.
  const headline = facts.style === 'headline';
  const labelColor = monogram
    ? tokens.secondaryColor
    : heritage
      ? (tokens.accentDeep ?? tokens.secondaryColor)
      : tokens.accentColor;
  // MYK9-3403: Banner boxes are a warm fill under a heavy rule in the club's color.
  const banner = facts.style === 'banner';
  const box = {
    flex: 1,
    ...(banner
      ? { borderTopWidth: 2.25, backgroundColor: fill ?? '#ffffff' }
      : monogram || heritage
        ? { borderTopWidth: 1, borderBottomWidth: 1 }
        : { borderWidth: 1 }),
    borderColor: tokens.secondaryColor,
    padding: 8,
    alignItems: 'center' as const,
    ...(headline
      ? {
          borderTopWidth: 2,
          borderBottomWidth: 0,
          borderColor: tokens.textColor,
          backgroundColor: inkSaver ? tokens.surfaceColor : '#e9e7df',
          alignItems: 'flex-start' as const,
        }
      : {}),
  };
  const label = {
    fontSize: 8,
    fontWeight: 700 as const,
    color: labelColor,
  };
  return (
    <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }} wrap={false}>
      {fees.map(fee => (
        <View key={fee.label} style={box}>
          <Text style={label}>{fee.label}</Text>
          <Text
            style={{
              fontFamily: tokens.displayFont,
              fontSize: 22,
              lineHeight: 1.3,
              color: tokens.textColor,
            }}
          >
            {fee.amount == null ? 'Not listed' : `$${fee.amount}`}
          </Text>
          <Text style={{ fontSize: 8 }}>
            {facts.trials.some(trial => trial.classFees)
              ? 'some classes differ'
              : 'per dog, per class'}
          </Text>
        </View>
      ))}
      <View style={box}>
        <Text style={label}>Accepted payment</Text>
        <Text
          style={{
            fontSize: 11,
            fontWeight: 700,
            textAlign: headline ? 'left' : 'center',
            marginTop: 6,
          }}
        >
          {paymentMethods.join(' · ') || 'Not listed'}
        </Text>
      </View>
    </View>
  );
}
