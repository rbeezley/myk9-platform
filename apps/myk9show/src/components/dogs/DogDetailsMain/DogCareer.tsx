import React from 'react';
import { Award } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useDogCareerNumbers } from '@/hooks/useDogCareerNumbers';
import { useDogSectionHref } from './useDogDetailsNavigation';

interface DogCareerProps {
  dogId: string;
  /** The primary owner can read the dog's whole history; anyone else may see part of it. */
  seesWholeHistory: boolean;
  /** False where the page has no Shows or Titles tab to open (the secretary's view). */
  linked: boolean;
}

function Stat({
  to,
  className,
  children,
}: {
  to: string | undefined;
  className: string;
  children: React.ReactNode;
}) {
  return to ? (
    <Link to={to} replace className={className}>
      {children}
    </Link>
  ) : (
    <span className={className}>{children}</span>
  );
}

/** Recorded titles and the three career numbers, under the header's actions. */
const DogCareer: React.FC<DogCareerProps> = ({ dogId, seesWholeHistory, linked }) => {
  const { qualifyingRuns, titlesEarned, showsEntered, recordedTitles } = useDogCareerNumbers(dogId);
  const showsHref = useDogSectionHref('shows');
  const resultsHref = useDogSectionHref('statistics');
  const titlesHref = useDogSectionHref('titles');

  const numbers = [
    { label: 'Qualifying runs', value: qualifyingRuns, href: resultsHref },
    { label: 'Titles earned', value: titlesEarned, href: titlesHref },
    { label: 'Shows entered', value: showsEntered, href: showsHref },
  ];

  return (
    <div className="dog-career">
      {recordedTitles.length > 0 && (
        <div className="dog-titles">
          <Award className="h-5 w-5 shrink-0 self-center" aria-hidden="true" />
          <ul aria-label="Recorded titles" className="contents">
            {recordedTitles.map(title => (
              <li key={title.id}>
                <Stat to={linked ? titlesHref : undefined} className="dog-title-chip">
                  {title.title}
                </Stat>
              </li>
            ))}
          </ul>
        </div>
      )}
      <ul className="dog-numbers">
        {numbers.map(({ label, value, href }) => (
          <li key={label}>
            <Stat to={linked ? href : undefined} className="dog-number">
              <span className="text-3xl font-bold">
                {value ?? (
                  <>
                    <span aria-hidden="true">&ndash;</span>
                    <span className="sr-only">Not available</span>
                  </>
                )}
              </span>
              <span className="text-sm text-muted-foreground">{label}</span>
            </Stat>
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
