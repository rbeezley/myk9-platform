import type { PremiumOfficerFact } from '@/features/premium/premiumFacts';
import { GuideSection } from './GuideSection';

interface OfficersSectionProps {
  officers: PremiumOfficerFact[];
  secretaryName: string | null;
  secretaryEmail: string | null;
}

/** The secretary to write to, then the club's officers and committee. */
export function OfficersSection({ officers, secretaryName, secretaryEmail }: OfficersSectionProps) {
  if (officers.length === 0 && !secretaryName && !secretaryEmail) return null;

  return (
    <GuideSection id="contacts" title="Club and event contacts">
      <ul className="fgl-rows">
        {(secretaryName || secretaryEmail) && (
          <li>
            <h3>Trial secretary</h3>
            {secretaryName && <p>{secretaryName}</p>}
            {secretaryEmail && (
              <a className="fgl-link" href={`mailto:${secretaryEmail}`}>
                {secretaryEmail}
              </a>
            )}
          </li>
        )}
        {officers.map((officer, index) => (
          <li key={`${officer.title}-${index}`}>
            <h3>{officer.title}</h3>
            <p>{officer.name}</p>
          </li>
        ))}
      </ul>
    </GuideSection>
  );
}
