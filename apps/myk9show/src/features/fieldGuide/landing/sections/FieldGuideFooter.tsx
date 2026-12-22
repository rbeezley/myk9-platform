import { Emblem } from './Emblem';

interface FieldGuideFooterProps {
  clubName: string;
  clubKnown: boolean;
  town: string | null;
  memberClubLanguage: string;
  venueAddress?: string | null;
}

export function FieldGuideFooter({
  clubName,
  clubKnown,
  town,
  memberClubLanguage,
  venueAddress,
}: FieldGuideFooterProps) {
  return (
    <footer className="fgl-footer">
      <Emblem clubName={clubKnown ? clubName : null} place={town} className="fgl-emblem-small" />
      <div>
        <p className="fgl-club">{clubName}</p>
        <p>{memberClubLanguage}</p>
        {venueAddress && <p>{venueAddress}</p>}
      </div>
    </footer>
  );
}
