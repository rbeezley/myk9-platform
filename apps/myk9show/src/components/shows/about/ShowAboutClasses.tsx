import { useState } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import type { ClassListReadState } from '@/pages/ShowDetailsPage.entryInventory';
import type { ClassInfo } from '@/components/shows/tabs/classInfo';
import type { Trial } from '@/components/trials/types/trial.types';
import { judgeLine, UNSET_JUDGE_LABEL } from '@/utils/classJudgeDisplay';
import { buildClassesOffered, type OfferedLevelNames, type OfferedTrial } from './classesOffered';
import { DETAILS_SUBHEADING } from './detailsStyles';

/** On a phone, a show with more trials than this folds them, the first one open. */
const MOST_TRIALS_LEFT_OPEN_ON_A_PHONE = 2;

/** "Novice A, B · Advanced"; a level with no name adds nothing to its element. */
function levelText(levels: OfferedLevelNames[]): string {
  return levels
    .map(({ level, sections }) => [level, sections.join(', ')].filter(Boolean).join(' '))
    .filter(Boolean)
    .join(' · ');
}

function TrialTitle({ trial }: { trial: OfferedTrial }) {
  return (
    <>
      <span className="font-semibold">{trial.day ?? trial.trialName}</span>
      {trial.day && <span className="text-muted-foreground"> · {trial.trialName}</span>}
    </>
  );
}

/** One judge for the whole trial is named once here, never on every row. */
function TrialClasses({ trial }: { trial: OfferedTrial }) {
  const [only, ...others] = trial.judges;
  const oneJudge = others.length === 0;
  if (trial.elements.length === 0) {
    return <p className="text-sm text-muted-foreground">No classes added yet.</p>;
  }
  return (
    <>
      {oneJudge && (
        <p className="text-xs text-muted-foreground">
          {only ? `${judgeLine(only)}, all classes` : UNSET_JUDGE_LABEL}
        </p>
      )}
      <dl className="mt-1 space-y-1 text-sm">
        {trial.elements.map(({ element, groups }) => (
          <div key={element} className="flex flex-wrap gap-x-3">
            <dt className="w-36 flex-none font-semibold">{element}</dt>
            <dd className="min-w-48 flex-1 space-y-1">
              {groups.map((group, index) => (
                <div key={index}>
                  <div>{levelText(group.levels)}</div>
                  {!oneJudge && (
                    <div className="text-xs text-muted-foreground">{judgeLine(group.judge)}</div>
                  )}
                </div>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </>
  );
}

function FoldedTrial({ trial, startOpen }: { trial: OfferedTrial; startOpen: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const named = trial.judges.filter(Boolean).join(', ');
  // A name alone would read as "judges everything"; say when some classes have nobody yet.
  const summary = named
    ? trial.judges.includes(null)
      ? `${named}, some to be announced`
      : named
    : UNSET_JUDGE_LABEL;
  return (
    <div className="py-1">
      <h4 className="text-sm font-normal">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="flex min-h-11 w-full items-center justify-between gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span>
            <TrialTitle trial={trial} />
            {trial.elements.length > 0 && (
              <span className="block text-xs text-muted-foreground">{summary}</span>
            )}
          </span>
          <span className="text-sm font-medium text-primary" aria-hidden="true">
            {open ? 'Hide' : 'Show'}
          </span>
        </button>
      </h4>
      {open && (
        <div className="pb-2">
          <TrialClasses trial={trial} />
        </div>
      )}
    </div>
  );
}

/**
 * The classes offered, by day and trial, with each judge (MYK9-3429): what a secretary reads out
 * when an exhibitor phones. Read-only, from the classes the show page has already loaded.
 */
export function ShowAboutClasses({
  trials,
  classes,
  readState = 'loading',
}: {
  trials: readonly Trial[];
  classes: readonly ClassInfo[];
  readState?: ClassListReadState | undefined;
}) {
  const isPhone = useMediaQuery('(max-width: 639px)');
  const offered = buildClassesOffered(trials, classes);
  const hasClasses = offered.some(trial => trial.elements.length > 0);
  const fold = isPhone && offered.length > MOST_TRIALS_LEFT_OPEN_ON_A_PHONE;

  // With nothing to list, only a finished read may say there are no classes.
  let notice: string | null = null;
  if (!hasClasses) {
    if (readState === 'error') notice = 'Classes are unavailable right now.';
    else if (readState === 'ready') notice = 'No classes added yet.';
  }

  return (
    <section aria-label="Classes offered" className="space-y-1 p-4">
      <h3 className={DETAILS_SUBHEADING}>Classes offered</h3>
      {!hasClasses ? (
        notice ? (
          <p className="text-sm">{notice}</p>
        ) : (
          <Skeleton className="h-5 w-56" aria-label="Loading classes" />
        )
      ) : fold ? (
        <div className="divide-y divide-border">
          {offered.map((trial, index) => (
            <FoldedTrial key={trial.trialId} trial={trial} startOpen={index === 0} />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,26rem),1fr))] gap-x-8 gap-y-4">
          {offered.map(trial => (
            <div key={trial.trialId}>
              <h4 className="text-sm font-normal">
                <TrialTitle trial={trial} />
              </h4>
              <TrialClasses trial={trial} />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
