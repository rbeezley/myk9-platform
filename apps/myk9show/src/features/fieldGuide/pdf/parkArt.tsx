/**
 * The Field Guide artwork for PDFs: the park emblem a club without a logo gets, the hills with
 * the scent dog, and the contour lines on the green bands (MYK9-3399).
 */
import { Image, Path, Svg, Text, View } from '@react-pdf/renderer';
import dogNose from '../art/dog-nose.png?inline';
import { CREAM, PINE } from '../theme';

/** Up to this many characters the name sits on the top arc; longer names run round the ring. */
const SHORT_NAME = 30;
const LONG_ARC = 290;
/** Past this the letters would sit on each other; the name is printed beside the emblem anyway. */
const RING_LIMIT = 40;

/** A circle or ellipse drawn as a path, the one shape every PDF surface here already uses. */
function oval(cx: number, cy: number, rx: number, ry = rx): string {
  return `M${cx - rx} ${cy}a${rx} ${ry} 0 1 0 ${rx * 2} 0a${rx} ${ry} 0 1 0 ${-rx * 2} 0z`;
}

/** react-pdf has no textPath, so each letter is placed and turned on its own. */
function RingText({
  text,
  size,
  box,
  color,
}: {
  text: string;
  size: number;
  box: number;
  color: string;
}) {
  const letters = [...text];
  const radius = box * 0.385;
  const fontSize = size * (box / 200);
  const arc = Math.min(text.length > SHORT_NAME ? LONG_ARC : 170, letters.length * 9);
  const step = letters.length > 1 ? arc / (letters.length - 1) : 0;
  const cell = fontSize * 1.4;
  return (
    <>
      {letters.map((letter, i) => {
        const angle = -arc / 2 + i * step;
        const radians = (angle * Math.PI) / 180;
        return (
          <Text
            key={i}
            style={{
              position: 'absolute',
              left: box / 2 + radius * Math.sin(radians) - cell / 2,
              top: box / 2 - radius * Math.cos(radians) - cell / 2,
              width: cell,
              height: cell,
              textAlign: 'center',
              fontFamily: 'National Park',
              fontWeight: 800,
              fontSize,
              lineHeight: 1.2,
              color,
              transform: `rotate(${angle}deg)`,
            }}
          >
            {letter}
          </Text>
        );
      })}
    </>
  );
}

export function PdfParkEmblem({
  size,
  clubName,
  color = PINE,
  lettering = CREAM,
}: {
  size: number;
  clubName: string;
  color?: string;
  /** Text on the `color` ring, for a club whose color is light. */
  lettering?: string;
}) {
  const scene = size * 0.57;
  const inset = (size - scene) / 2;
  const name = clubName.trim().toUpperCase();
  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox="0 0 200 200">
        <Path d={oval(100, 100, 98)} fill={CREAM} />
        <Path d={oval(100, 100, 92)} fill={color} />
        <Path d={oval(100, 100, 61)} fill={CREAM} />
        <Path d={oval(100, 100, 57)} fill="#f6e3ae" />
        <Path d={oval(128, 72, 13)} fill="#e59a3c" />
        <Path d="M45 120l25-22 26 20 24-18 35 29a57 57 0 0 1 -13 15H55z" fill="#a9b08a" />
        <Path d="M48 134q28-12 62-4t43-4a57 57 0 0 1 -105 8z" fill="#a4471f" />
      </Svg>
      <Image
        src={dogNose}
        style={{
          position: 'absolute',
          left: inset + scene * 0.12,
          top: inset + scene * 0.22,
          width: scene * 0.76,
          height: scene * 0.64,
        }}
      />
      {name && name.length <= RING_LIMIT && (
        <RingText
          text={name}
          size={name.length > SHORT_NAME ? 13 : 15}
          box={size}
          color={lettering}
        />
      )}
    </View>
  );
}

export function PdfLandscape({ width, height }: { width: number; height: number }) {
  // The hills are drawn on an 816 x 190 sheet and stretched to the page.
  const dogWidth = width * 0.17;
  return (
    <View style={{ width, height }}>
      <Svg width={width} height={height} viewBox="0 0 816 190" preserveAspectRatio="none">
        <Path d="M0 0h816v190H0z" fill="#f6e3ae" />
        <Path d={oval(650, 46, 30)} fill="#e59a3c" />
        <Path d="M0 110q120-60 250-30t260-25 306 10v125H0z" fill="#a9b08a" />
        <Path d="M0 150q200-55 420-20t396-20v80H0z" fill="#4f6f55" />
        <Path d="M0 170q240-30 450-5t366-15v40H0z" fill="#a4471f" />
        <Path
          d="M0 182q200-14 330-10t150-6"
          fill="none"
          stroke="#f6e3ae"
          strokeWidth={5}
          strokeDasharray="16 10"
        />
        <Path
          d="M180 152l15-44 15 44zM205 158l12-34 12 34zM660 152l14-42 14 42zM688 156l18-52 18 52zM752 158l13-38 13 38zM90 160l18-55 18 55zM130 165l14-40 14 40zM720 150l18-55 18 55z"
          fill="#1c3b29"
        />
      </Svg>
      <Image
        src={dogNose}
        style={{
          position: 'absolute',
          left: width * 0.4,
          bottom: height * 0.06,
          width: dogWidth,
          height: dogWidth * (352 / 420),
        }}
      />
    </View>
  );
}

/** Faint map contour lines, laid behind the words on a club-colored band. */
export function PdfContours({ width, height }: { width: number; height: number }) {
  const rings = [1, 2, 3, 4, 5, 6];
  const centres = [
    { cx: width * 0.14, cy: height * 0.55 },
    { cx: width * 0.86, cy: height * 0.2 },
  ];
  return (
    <Svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      style={{ position: 'absolute', top: 0, left: 0 }}
    >
      {centres.flatMap(({ cx, cy }) =>
        rings.map(i => (
          <Path
            key={`${cx}-${i}`}
            d={oval(cx, cy, i * 17, i * 10)}
            fill="none"
            stroke="#ffffff"
            strokeWidth={0.6}
            strokeOpacity={0.12}
          />
        ))
      )}
    </Svg>
  );
}
