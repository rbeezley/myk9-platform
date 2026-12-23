/** The club's logo, or its initials in the Monogram double ring when it has none (MYK9-3400). */
import { ClubEmblem } from '@/features/_shared/landing/ClubEmblem';
import { MONOGRAM_MONOGRAM_FAMILY } from '../fonts';
import { MONOGRAM_CLUB_COLOR } from '../tokens';

interface MonogramMarkProps {
  letters: string;
  clubName: string;
  logoUrl?: string | null | undefined;
  size: number;
  /** Ring and initials; defaults to the page's club color. */
  color?: string;
}

export function MonogramMark({
  letters,
  clubName,
  logoUrl,
  size,
  color = `var(--mg-club-ink, ${MONOGRAM_CLUB_COLOR})`,
}: MonogramMarkProps) {
  return (
    <span style={{ flex: 'none', display: 'inline-flex', width: size, height: size }}>
      <ClubEmblem
        className="mg-mark__logo"
        logoUrl={logoUrl}
        clubName={clubName}
        fallback={
          <span
            aria-hidden="true"
            data-testid="monogram-ring"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '100%',
              height: '100%',
              borderRadius: '50%',
              border: `1px solid ${color}`,
              outline: `1px solid ${color}`,
              outlineOffset: -Math.max(4, Math.round(size / 20)),
              color,
              fontFamily: MONOGRAM_MONOGRAM_FAMILY,
              fontSize: Math.round(size * (letters.length > 3 ? 0.27 : 0.34)),
              lineHeight: 1,
            }}
          >
            {letters || '?'}
          </span>
        }
      />
    </span>
  );
}
