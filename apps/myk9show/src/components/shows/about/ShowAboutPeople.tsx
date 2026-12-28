import { Skeleton } from '@/components/ui/skeleton';
import { getDisplayableJudges } from '@/components/shows/overview/overviewJudges';
import { useShowOfficials, type ShowOfficial } from '@/hooks/queries/useShowOfficials';
import type { ShowJudgeAssignment } from '@/types/judge-types';
import { DETAILS_SUBHEADING } from './detailsStyles';

const OFFICIAL_ROLE_LABEL: Record<ShowOfficial['role'], string> = {
  chairman: 'Trial Chair',
  secretary: 'Trial Secretary',
  steward: 'Steward',
};

function officialName(official: ShowOfficial): string {
  return `${official.firstName} ${official.lastName}`.trim() || 'Unknown';
}

/**
 * Judges and officials as compact lines (MYK9-3253), one per person: the judge's class count, the
 * official's role and email. Same reads and same filters as the exhibitor's cards (judges with no
 * real name are left out); officials that cannot be read are simply not listed.
 */
export function ShowAboutPeople({
  showId,
  judges,
}: {
  showId: string;
  judges: ShowJudgeAssignment[] | undefined;
}) {
  const officials = useShowOfficials(showId);
  const shownJudges = getDisplayableJudges(judges);
  const people = officials.data
    ? [...officials.data.chairmen, ...officials.data.secretaries, ...officials.data.stewards]
    : [];
  return (
    <section aria-label="Judges and officials" className="space-y-1 p-4">
      <h3 className={DETAILS_SUBHEADING}>Judges and officials</h3>
      <ul className="space-y-1 text-sm">
        {shownJudges.length === 0 && (
          <li className="text-muted-foreground">No judges assigned yet.</li>
        )}
        {shownJudges.map((judge, index) => {
          const classCount = judge.assignedClasses?.length || 0;
          return (
            <li key={judge.judgeId || `${judge.judgeName}-${index}`}>
              {judge.judgeName}
              <span className="text-muted-foreground">
                {' '}
                · Judge
                {classCount > 0 && ` · ${classCount} class${classCount === 1 ? '' : 'es'}`}
              </span>
            </li>
          );
        })}
        {people.map(official => (
          <li key={`${official.role}-${official.personId}`} className="break-words">
            {officialName(official)}
            <span className="text-muted-foreground"> · {OFFICIAL_ROLE_LABEL[official.role]}</span>
            {official.email && (
              <>
                <span className="text-muted-foreground"> · </span>
                <a
                  href={`mailto:${official.email}`}
                  className="text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {official.email}
                </a>
              </>
            )}
          </li>
        ))}
      </ul>
      {officials.isLoading && <Skeleton className="h-5 w-48" aria-label="Loading officials" />}
    </section>
  );
}
