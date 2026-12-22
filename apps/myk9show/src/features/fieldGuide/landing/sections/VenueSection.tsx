import { MapPin } from 'lucide-react';
import type { LandingAccommodation, LandingData } from '@/features/_shared/landing/landingData';
import { buildVenueMapsUrls } from '@/utils/venueMaps';
import { GuideSection } from './GuideSection';

interface VenueSectionProps {
  venueLine: string | null;
  /** Empty when the show holds no address: no Directions link is offered then. */
  mapsTarget: string;
  accommodations: LandingAccommodation[];
  vetClinic: LandingData['vetClinic'];
}

const telHref = (phone: string) => `tel:${phone.replace(/[^0-9+]/g, '')}`;

export function VenueSection({
  venueLine,
  mapsTarget,
  accommodations,
  vetClinic,
}: VenueSectionProps) {
  return (
    <GuideSection id="venue" title="Venue and directions" icon={MapPin}>
      <p className="fgl-address">{venueLine}</p>
      {mapsTarget && (
        <a
          className="fgl-link"
          href={buildVenueMapsUrls(mapsTarget).directionsUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          Get directions
        </a>
      )}
      {accommodations.length > 0 && (
        <>
          <h3>Places to stay</h3>
          <ul className="fgl-rows">
            {accommodations.map((place, index) => (
              <li key={`${place.name}-${index}`}>
                <strong>{place.name}</strong>
                {place.type && <p>{place.type}</p>}
                {place.address && <p>{place.address}</p>}
                {place.phone && (
                  <a className="fgl-link" href={telHref(place.phone)}>
                    {place.phone}
                  </a>
                )}
                {place.url && (
                  <a className="fgl-link" href={place.url} target="_blank" rel="noreferrer">
                    {place.url}
                  </a>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {vetClinic && (
        <>
          <h3>Nearest veterinary clinic</h3>
          <p>
            {vetClinic.name}
            {vetClinic.address ? `, ${vetClinic.address}` : ''}
          </p>
          {vetClinic.phone && (
            <a className="fgl-link" href={telHref(vetClinic.phone)}>
              {vetClinic.phone}
            </a>
          )}
        </>
      )}
    </GuideSection>
  );
}
