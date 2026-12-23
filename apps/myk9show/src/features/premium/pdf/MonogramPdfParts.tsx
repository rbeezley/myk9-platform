/** MYK9-3400: the ornaments the Monogram PDF pages share. */
import { Text, View } from '@react-pdf/renderer';

/** The club's initials in a double ring, for a club with no logo. */
export function MonogramMark({
  letters,
  size,
  color,
}: {
  letters: string;
  size: number;
  color: string;
}) {
  const ring = {
    borderWidth: 0.75,
    borderColor: color,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  };
  const gap = Math.max(2, Math.round(size / 24));
  const inner = size - gap * 2;
  return (
    <View style={{ ...ring, width: size, height: size, borderRadius: size / 2 }}>
      <View style={{ ...ring, width: inner, height: inner, borderRadius: inner / 2 }}>
        <Text
          style={{
            fontFamily: 'Italiana',
            fontSize: size * (letters.length > 3 ? 0.27 : 0.34),
            lineHeight: 1,
            color,
          }}
        >
          {letters}
        </Text>
      </View>
    </View>
  );
}

/** Hairline, diamond, hairline. The diamond is drawn: no PDF face here carries the glyph. */
export function MonogramRule({ color }: { color: string }) {
  const line = { flex: 1, borderTopWidth: 0.75, borderTopColor: color };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <View style={line} />
      <View style={{ width: 4, height: 4, backgroundColor: color, transform: 'rotate(45deg)' }} />
      <View style={line} />
    </View>
  );
}
