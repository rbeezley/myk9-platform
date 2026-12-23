/** MYK9-3401: the Heritage crest and ornament rule, for the premium list and the entry blank. */
import { Path, Svg, Text, View } from '@react-pdf/renderer';
import { clubInitials } from '../../_shared/landing/ClubEmblem';

/** The faces have no diamond glyph, so it is drawn. */
function Diamond({ size, color }: { size: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 10 10">
      <Path d="M5 0L6.5 3.5L10 5L6.5 6.5L5 10L3.5 6.5L0 5L3.5 3.5Z" fill={color} />
    </Svg>
  );
}

export function HeritageCrestMark({
  clubName,
  size,
  color,
}: {
  clubName: string;
  size: number;
  color: string;
}) {
  return (
    <View style={{ width: size, height: size, position: 'relative', alignItems: 'center' }}>
      <Svg
        width={size}
        height={size}
        viewBox="0 0 120 120"
        style={{ position: 'absolute', top: 0, left: 0 }}
      >
        <Path
          d="M60 6l46 14v36c0 30-20 48-46 58C34 104 14 86 14 56V20z"
          fill="none"
          stroke={color}
          strokeWidth={3}
        />
        <Path
          d="M60 14l39 12v30c0 25-16 40-39 50-23-10-39-25-39-50V26z"
          fill="none"
          stroke={color}
          strokeWidth={1}
        />
      </Svg>
      <View style={{ marginTop: size * 0.22 }}>
        <Diamond size={size * 0.1} color={color} />
      </View>
      <Text
        style={{
          fontFamily: 'Cormorant Garamond',
          fontWeight: 600,
          fontSize: size * 0.22,
          lineHeight: 1.1,
          color,
          marginTop: size * 0.05,
        }}
      >
        {clubInitials(clubName)}
      </Text>
    </View>
  );
}

export function HeritageRule({ color, accent }: { color: string; accent: string }) {
  const line = { flex: 1, borderTopWidth: 0.5, borderTopColor: color } as const;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <View style={line} />
      <Diamond size={6} color={accent} />
      <View style={line} />
    </View>
  );
}
