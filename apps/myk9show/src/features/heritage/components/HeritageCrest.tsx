/** The club's logo, or an engraved crest of its initials when it has none (MYK9-3401). */
import { ClubEmblem, clubInitials } from '@/features/_shared/landing/ClubEmblem';
import { HERITAGE_DISPLAY_FAMILY } from '../fonts';
import { heritageColors, heritageOrnaments } from '../tokens';

interface HeritageCrestProps {
  clubName: string;
  logoUrl?: string | null | undefined;
  size: number;
  /** Shield and initials; defaults to the page's club color. */
  color?: string;
}

export function HeritageCrest({
  clubName,
  logoUrl,
  size,
  color = `var(--hl-claret, ${heritageColors.claret})`,
}: HeritageCrestProps) {
  return (
    <span style={{ flex: 'none', display: 'inline-flex', width: size, height: size }}>
      <ClubEmblem
        className="hl-crest__logo"
        logoUrl={logoUrl}
        clubName={clubName}
        fallback={
          <svg
            width={size}
            height={size}
            viewBox="0 0 120 120"
            aria-hidden="true"
            data-testid="heritage-crest"
          >
            <path
              d="M60 6l46 14v36c0 30-20 48-46 58C34 104 14 86 14 56V20z"
              fill="none"
              stroke={color}
              strokeWidth="3"
            />
            <path
              d="M60 14l39 12v30c0 25-16 40-39 50-23-10-39-25-39-50V26z"
              fill="none"
              stroke={color}
            />
            <text x="60" y="40" textAnchor="middle" fontSize="14" fill={color}>
              {heritageOrnaments.diamond}
            </text>
            <text
              x="60"
              y="70"
              textAnchor="middle"
              fontFamily={HERITAGE_DISPLAY_FAMILY}
              fontWeight="600"
              fontSize="28"
              fill={color}
            >
              {clubInitials(clubName)}
            </text>
          </svg>
        }
      />
    </span>
  );
}
