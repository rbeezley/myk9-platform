import { Emblem } from './Emblem';

interface FieldGuideFooterProps {
  logoUrl?: string | null | undefined;
  clubName: string;
  clubKnown: boolean;
  town: string | null;
  memberClubLanguage: string;
  venueAddress?: string | null;
}

export function FieldGuideFooter({
  logoUrl,
  clubName,
  clubKnown,
  town,
  memberClubLanguage,
  venueAddress,
}: FieldGuideFooterProps) {
  return (
    <footer className="fgl-footer">
      <Emblem
        logoUrl={logoUrl}
        clubName={clubKnown ? clubName : null}
        place={town}
        className="fgl-emblem-small"
      />
      <div>
        <p className="fgl-club">{clubName}</p>
        <p>{memberClubLanguage}</p>
        {venueAddress && <p>{venueAddress}</p>}
      </div>
    </footer>
  );
}
