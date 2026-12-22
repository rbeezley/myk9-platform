import React from 'react';
import { Award } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useDogCareerNumbers } from '@/hooks/useDogCareerNumbers';
import { useDogSectionHref } from './useDogDetailsNavigation';

interface DogCareerProps {
  dogId: string;
  /** The primary owner can read the dog's whole history; anyone else may see part of it. */
  seesWholeHistory: boolean;
}

/** Recorded titles and the three career numbers, under the header's actions. */
const DogCareer: React.FC<DogCareerProps> = ({ dogId, seesWholeHistory }) => {
  const { qualifyingRuns, titlesEarned, showsEntered, recordedTitles } = useDogCareerNumbers(dogId);
  const showsHref = useDogSectionHref('shows');
  const titlesHref = useDogSectionHref('titles');

  const numbers = [
    { label: 'Qualifying runs', value: qualifyingRuns, href: showsHref },
    { label: 'Titles earned', value: titlesEarned, href: titlesHref },
    { label: 'Shows entered', value: showsEntered, href: showsHref },
  ];

  return (
    <div className="dog-career">
      {recordedTitles.length > 0 && (
        <ul aria-label="Recorded titles" className="dog-titles">
          <Award className="h-5 w-5 shrink-0 self-center" aria-hidden="true" />
          {recordedTitles.map(title => (
            <li key={title.id}>
              <Link to={titlesHref} replace className="dog-title-chip">
                {title.title}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <ul className="dog-numbers">
        {numbers.map(({ label, value, href }) => (
          <li key={label}>
            <Link to={href} replace className="dog-number">
              <span className="text-3xl font-bold">
                {value ?? <span aria-label="Not available">&ndash;</span>}
              </span>
              <span className="text-sm text-muted-foreground">{label}</span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-sm text-muted-foreground">
        {seesWholeHistory
          ? 'Titles are those on record. Runs and shows are those in myK9.'
          : 'Counts cover only what your account can see.'}
      </p>
    </div>
  );
};

export default DogCareer;
