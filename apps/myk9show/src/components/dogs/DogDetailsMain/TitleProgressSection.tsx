/**
 * Overview's "Working toward": a ring for each title closest to done. The Titles tab owns the
 * trails and the runs behind them.
 *
 * Premium-only, mounted by DogDetailsTabs. INTENT: free users see no teaser
 * here — the Titles tab's locked-view treatment is the single upgrade path for Title
 * Progress and Statistics, so Overview never repeats a competing upgrade card
 * (spec: exhibitor-dog-management "Premium locks preserve the free dog
 * workspace").
 */

import React from 'react';
import { Link } from 'react-router-dom';
import { useTitleProgress } from '@/hooks/useTitleProgress';
import ProgressRing from '@/components/dogs/DogDetails/TitleTracking/ProgressRing';
import UncountedRunsNote from '@/components/dogs/DogDetails/UncountedRunsNote';
import { useDogSectionHref } from './useDogDetailsNavigation';

interface TitleProgressSectionProps {
  dogId: string;
}

const TitleProgressSection: React.FC<TitleProgressSectionProps> = ({ dogId }) => {
  const { progressBySport, uncountedCount, isLoading } = useTitleProgress(dogId);
  const titlesHref = useDogSectionHref('titles');
  // Champion and level titles count element titles, not runs, so they get no ring here.
  const closest = Object.values(progressBySport)
    .flat()
    .filter(
      t =>
        !t.isEarned && t.prerequisiteMet && t.earnedLegs > 0 && t.requiredElementTitles.length === 0
    )
    .sort((a, b) => b.percentage - a.percentage)
    .slice(0, 3);

  if (isLoading) {
    return (
      <section aria-busy="true">
        <div className="h-4 w-32 bg-muted animate-pulse rounded" />
        <div className="mt-3 h-20 bg-muted animate-pulse rounded-xl" />
      </section>
    );
  }
  if (closest.length === 0 && !(uncountedCount > 0)) return null;

  return (
    <section>
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold">Working toward</h2>
        <Link
          to={titlesHref}
          replace
          className="inline-flex min-h-11 items-center text-sm text-primary hover:underline"
        >
          All titles
        </Link>
      </div>
      {closest.length > 0 && (
        <ul className="dog-rings">
          {closest.map(title => (
            <li key={title.titleId} className="dog-rings-item">
              <ProgressRing have={title.earnedLegs} need={title.requiredLegs} />
              <span className="font-semibold">{title.abbreviation}</span>
              <span className="text-sm text-muted-foreground">{title.fullName}</span>
            </li>
          ))}
        </ul>
      )}
      {closest.length > 0 && (
        <p className="mt-2 text-sm text-muted-foreground">
          myK9&rsquo;s count of the qualifying runs your account can see here.
        </p>
      )}
      <UncountedRunsNote count={uncountedCount} className="mt-2" />
    </section>
  );
};

export default TitleProgressSection;
