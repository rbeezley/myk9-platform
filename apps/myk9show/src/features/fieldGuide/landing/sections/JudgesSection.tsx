import { Users } from 'lucide-react';
import type { LandingJudge } from '@/features/_shared/landing/landingData';
import { GuideSection } from './GuideSection';

/** Who is judging, where they come from, and which trials they sit. */
export function JudgesSection({ judges }: { judges: LandingJudge[] }) {
  if (!judges.length) return null;

  return (
    <GuideSection id="judges" title="Your judges" icon={Users}>
      <ul className="fgl-rows">
        {judges.map(judge => (
          <li key={judge.id}>
            <h3>{judge.name}</h3>
            {judge.city && <p>{judge.city}</p>}
            {judge.trials.length > 0 && <p>{judge.trials.join(', ')}</p>}
          </li>
        ))}
      </ul>
    </GuideSection>
  );
}
