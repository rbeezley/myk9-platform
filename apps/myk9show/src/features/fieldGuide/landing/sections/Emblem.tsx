import { ClubEmblem } from '@/features/_shared/landing/ClubEmblem';
import { useId } from 'react';
import dogNose from '../art/dog-nose.webp';

interface EmblemProps {
  logoUrl?: string | null | undefined;
  /** Null when the club's name is not known: the ring then carries no club. */
  clubName: string | null;
  place: string | null;
  className?: string;
}

/** Up to this many characters the name sits on the top arc and the town along the bottom. */
const SHORT_NAME = 34;

/** The club's own logo; without one, or if it will not load, the park emblem. */
export function Emblem({ logoUrl, clubName, place, className = '' }: EmblemProps) {
  return (
    <ClubEmblem
      className={`${className} fgl-logo`}
      logoUrl={logoUrl}
      clubName={clubName ?? 'Club'}
      fallback={<ParkEmblem clubName={clubName} place={place} className={className} />}
    />
  );
}

/**
 * The park emblem a club gets without doing anything: its name round the ring, its town, and a
 * scent dog on a rise. Decorative beside the printed club name, so it has its own short label.
 */
function ParkEmblem({ clubName, place, className }: Omit<EmblemProps, 'logoUrl'>) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const name = (clubName ?? '').toUpperCase();
  const town = (place ?? '').toUpperCase();
  const long = name.length > SHORT_NAME;

  const ring = (path: string, text: string, size: number, length: number) => (
    <text fontSize={size}>
      <textPath
        href={`#${id}-${path}`}
        startOffset="50%"
        textAnchor="middle"
        textLength={Math.round(length)}
        lengthAdjust="spacingAndGlyphs"
      >
        {text}
      </textPath>
    </text>
  );

  return (
    <svg
      className={className}
      viewBox="0 0 200 200"
      role="img"
      aria-label={clubName ? `Emblem for ${clubName}` : 'Show emblem'}
    >
      <circle cx="100" cy="100" r="98" className="fgl-emblem-paper" />
      <circle cx="100" cy="100" r="92" className="fgl-emblem-club" />
      <circle cx="100" cy="100" r="61" className="fgl-emblem-paper" />
      <path id={`${id}-top`} d="M24 100a76 76 0 01152 0" fill="none" />
      <path id={`${id}-bottom`} d="M17 100a83 83 0 00166 0" fill="none" />
      <path id={`${id}-round`} d="M38 144A76 76 0 1 1 162 144" fill="none" />
      <g className="fgl-emblem-lettering">
        {name && !long && ring('top', name, 15, Math.min(225, name.length * 10.2))}
        {name && long && ring('round', name, 13, Math.min(322, name.length * 8.6))}
        {town && !long && ring('bottom', town, 15, Math.min(200, town.length * 10.5))}
      </g>
      <clipPath id={`${id}-scene`}>
        <circle cx="100" cy="100" r="57" />
      </clipPath>
      <g clipPath={`url(#${id}-scene)`}>
        <rect x="40" y="40" width="120" height="120" fill="#f6e3ae" />
        <circle cx="132" cy="70" r="13" fill="#e59a3c" />
        <path d="M40 112l30-26 26 20 24-18 40 34v40H40z" fill="#a9b08a" />
        <path d="M40 138q34-16 70-6t50-6v40H40z" fill="#a4471f" />
        <image
          href={dogNose}
          x="56"
          y="62"
          width="88"
          height="80"
          preserveAspectRatio="xMidYMax meet"
        />
      </g>
      {town && long && (
        <>
          <rect x="34" y="150" width="132" height="24" rx="5" className="fgl-emblem-ribbon" />
          <text x="100" y="167" textAnchor="middle" fontSize="14" fill="#1d2a22">
            {town}
          </text>
        </>
      )}
    </svg>
  );
}
