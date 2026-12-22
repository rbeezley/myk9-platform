import { useMemo } from 'react';
import dogNose from '../art/dog-nose.webp';

const WIDTH = 1366;
const FLOOR = 340;

/** A small seeded generator, so one club always gets the same hills and two clubs differ. */
function seeded(seed: string) {
  let state = 2166136261;
  for (const char of seed) state = Math.imul(state ^ char.charCodeAt(0), 16777619);
  return (min: number, max: number) => {
    state = Math.imul(state ^ (state >>> 15), 2246822507) ^ (state >>> 13);
    return min + ((state >>> 0) / 4294967295) * (max - min);
  };
}

type Rand = ReturnType<typeof seeded>;

function ridge(rand: Rand, base: number, amplitude: number, segments: number): string {
  const points = Array.from({ length: segments + 1 }, (_, i) => [
    (WIDTH * i) / segments,
    Math.round(base + rand(-amplitude, amplitude)),
  ]) as Array<[number, number]>;
  let [x, y] = points[0] ?? [0, base];
  let path = `M0 ${FLOOR}L0 ${y}`;
  for (const [nx, ny] of points.slice(1)) {
    const bend = (nx - x) * 0.45;
    path += `C${Math.round(x + bend)} ${y} ${Math.round(nx - bend)} ${ny} ${Math.round(nx)} ${ny}`;
    [x, y] = [nx, ny];
  }
  return `${path}L${WIDTH} ${FLOOR}z`;
}

function pine(x: number, y: number, height: number): string {
  const w = height * 0.42;
  const h = height * 0.45;
  return `M${x} ${y - height}l${w * 0.6} ${h}h${-w * 0.25}l${w * 0.6} ${h}H${x - w * 0.95}l${w * 0.6} ${-h}h${-w * 0.25}z`;
}

/** The scenery a show gets without a cover photo: ridges, sun, pines, a trail and a dog. */
export function Landscape({ seed }: { seed: string }) {
  const scene = useMemo(() => {
    const rand = seeded(seed);
    const far = ridge(rand, 150, 48, Math.round(rand(5, 8)));
    const middle = ridge(rand, 205, 34, Math.round(rand(4, 6)));
    const near = ridge(rand, 276, 14, 4);
    const sun = [250, 390, 940, 1080][Math.floor(rand(0, 3.999))] ?? 940;
    const pines = [rand(60, 260), rand(330, 500), rand(1050, 1310)]
      .flatMap(centre =>
        Array.from({ length: Math.round(rand(4, 8)) }, () =>
          pine(Math.round(centre + rand(-70, 70)), Math.round(245 + rand(0, 30)), rand(38, 82))
        )
      )
      .join('');
    return { far, middle, near, sun, pines };
  }, [seed]);

  return (
    <svg
      className="fgl-scape"
      viewBox={`0 60 ${WIDTH} 280`}
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <rect width={WIDTH} height={FLOOR} fill="#f4dfae" />
      <rect width={WIDTH} height="120" fill="#f9ecc9" />
      <circle cx={scene.sun} cy="162" r="58" fill="#e59a3c" />
      <path d={scene.far} className="fgl-scape-far" />
      <path d={scene.middle} className="fgl-scape-middle" />
      <path d={scene.pines} className="fgl-scape-pines" />
      <path d={scene.near} fill="#a4471f" />
      <path
        d="M430 340C520 300 700 326 730 300S790 286 836 276"
        fill="none"
        stroke="#f4dfae"
        strokeWidth="7"
        strokeLinecap="round"
        strokeDasharray="14 16"
      />
      <path d="M692 340C770 300 800 268 862 268S980 302 1052 340z" className="fgl-scape-pines" />
      <image
        href={dogNose}
        x="788"
        y="176"
        width="150"
        height="104"
        preserveAspectRatio="xMidYMax meet"
      />
    </svg>
  );
}
