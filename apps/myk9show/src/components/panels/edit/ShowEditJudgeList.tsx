/**
 * The judges in Edit show's Judges section (MYK9-3699): a search box, the judges on this show,
 * then everyone else who is qualified, one line each. The others scroll in their own box so
 * that hundreds of judges do not push the rest of Edit show out of reach.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { judgeMatchesSearch } from '@/features/judges/qualifiedJudges';
import type { ShowJudgeAssignment } from '@/types/judge-types';
import { JudgeAffiliation } from './JudgeAffiliationField';
import { JudgeClassCount } from './JudgeClassAssignments';

export interface ListedJudge {
  id: string;
  name: string;
  /** This organization's active judge numbers. */
  numbers: string[];
  /** "AKC #12345", shown beside the name and never cut short. */
  credential: string;
  /** "Scent Work, Rally", cut short when the line is full. */
  disciplines: string;
}

/**
 * Whether a judge can be taken off the show, and if not, why. Unchecking removes only show-level
 * rows, so a class row on record (`assignedClasses`) would survive the save and bring them back.
 * That record can outlive the class it names, so what to tell the secretary follows the classes
 * they have now (`counts`, the number shown beside them).
 */
function removalBlock(
  assignment: ShowJudgeAssignment,
  counts: ReadonlyMap<string, number> | null
): string | null {
  if (assignment.hasShowLevelAssignment === true && !assignment.assignedClasses?.length) {
    return null;
  }
  return counts && !counts.get(assignment.judgeId)
    ? 'An earlier class assignment is still on record, so they stay on the show.'
    : 'To remove them, change the judge on each of their classes.';
}

function JudgeLine({
  id,
  name,
  detail,
  extra,
  checked,
  disabled = false,
  onToggle,
  aside,
  children,
}: {
  id: string;
  name: string;
  detail?: string;
  extra?: string;
  checked: boolean;
  disabled?: boolean;
  /** Without it the judge has no checkbox. */
  onToggle?: ((checked: boolean) => void) | undefined;
  /** Short text at the end of the line. */
  aside?: ReactNode;
  children?: ReactNode;
}) {
  const inputId = `judge-${id}`;
  const text = (
    <>
      <span className="font-medium">{name}</span>
      {detail && <span className="whitespace-nowrap text-sm text-muted-foreground">{detail}</span>}
      {extra && (
        <span className="min-w-16 flex-1 basis-0 truncate text-sm text-muted-foreground">
          · {extra}
        </span>
      )}
    </>
  );
  return (
    <div className="flex items-start gap-3 px-3" data-judge={id}>
      {onToggle && (
        <Checkbox
          id={inputId}
          className="mt-3.5"
          checked={checked}
          disabled={disabled}
          onCheckedChange={value => onToggle(value === true)}
        />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex flex-col sm:flex-row sm:items-center sm:gap-2">
          {onToggle ? (
            <label
              htmlFor={inputId}
              className="flex min-h-11 min-w-0 flex-1 cursor-pointer flex-wrap content-center items-center gap-x-2"
            >
              {text}
            </label>
          ) : (
            <div className="flex min-h-11 min-w-0 flex-1 flex-wrap content-center items-center gap-x-2">
              {text}
            </div>
          )}
          {aside && <div className="-mt-2 shrink-0 pb-2 sm:mt-0 sm:pb-0 [&>p]:mt-0">{aside}</div>}
        </div>
        {children}
      </div>
    </div>
  );
}

export function ShowEditJudgeList({
  organization,
  judges,
  unlisted,
  assigned,
  classCounts,
  canOpenPeople,
  onToggle,
}: {
  organization: string;
  /** Judges qualified for this show's organization. */
  judges: readonly ListedJudge[];
  /** Assigned to the show but no longer qualified, so `judges` cannot list them. */
  unlisted: readonly ShowJudgeAssignment[];
  assigned: readonly ShowJudgeAssignment[];
  classCounts: ReadonlyMap<string, number> | null;
  canOpenPeople: boolean;
  onToggle: (judgeId: string, judgeName: string, checked: boolean) => void;
}) {
  const [search, setSearch] = useState('');
  const assignmentFor = new Map(assigned.map(a => [a.judgeId, a]));
  const onShow = judges.filter(judge => assignmentFor.has(judge.id));
  const others = judges.filter(judge => !assignmentFor.has(judge.id));
  const matches = others.filter(judge => judgeMatchesSearch(judge.name, judge.numbers, search));
  const matchIsOnShow =
    search.trim() !== '' &&
    onShow.some(judge => judgeMatchesSearch(judge.name, judge.numbers, search));

  // Ticking a judge moves their row between the two lists; keep the keyboard on it. A row that
  // leaves the screen (unticked and filtered out) hands the keyboard to the search box.
  const toggled = useRef<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!toggled.current) return;
    // The checkbox's `id` is on Base UI's hidden input, so find the box itself by its row.
    // focus() scrolls the box into view when it has moved off screen.
    const box = document.querySelector<HTMLElement>(
      `[data-judge="${CSS.escape(toggled.current)}"] [role="checkbox"]`
    );
    (box ?? searchRef.current)?.focus();
    toggled.current = null;
  }, [assigned]);
  const toggle = (judgeId: string, judgeName: string) => (checked: boolean) => {
    toggled.current = judgeId;
    onToggle(judgeId, judgeName, checked);
  };

  const onShowCount = onShow.length + unlisted.length;

  return (
    <div className="space-y-4">
      {onShowCount > 0 && (
        <div>
          <h4 className="mb-1 text-sm font-semibold">On this show ({onShowCount})</h4>
          <div className="divide-y divide-border rounded-xl border bg-muted/30">
            {onShow.map(judge => {
              const assignment = assignmentFor.get(judge.id);
              const blocked = assignment ? removalBlock(assignment, classCounts) : null;
              return (
                <JudgeLine
                  key={judge.id}
                  id={judge.id}
                  name={judge.name}
                  detail={judge.credential}
                  extra={judge.disciplines}
                  checked
                  disabled={blocked !== null}
                  onToggle={toggle(judge.id, judge.name)}
                  aside={<JudgeClassCount judgeId={judge.id} counts={classCounts} />}
                >
                  <div className="pb-2 empty:hidden">
                    {blocked && <p className="text-sm text-muted-foreground">{blocked}</p>}
                    <JudgeAffiliation judgeId={judge.id} />
                  </div>
                </JudgeLine>
              );
            })}
            {/* Unchecking only removes show-level rows; a class-only judge must be changed on the class. */}
            {unlisted.map(aj => {
              const blocked = removalBlock(aj, classCounts);
              return (
                <div key={aj.judgeId} className="bg-warning/10">
                  <JudgeLine
                    id={aj.judgeId}
                    name={aj.judgeName}
                    checked
                    onToggle={blocked === null ? toggle(aj.judgeId, aj.judgeName) : undefined}
                    aside={<JudgeClassCount judgeId={aj.judgeId} counts={classCounts} />}
                  >
                    <div className="pb-2">
                      <p className="mt-1 text-sm text-muted-foreground">
                        Not qualified for {organization} shows. Add an active {organization}{' '}
                        qualification to this judge
                        {blocked === null
                          ? ', or uncheck to remove them from this show.'
                          : `. ${blocked}`}
                      </p>
                      {canOpenPeople && (
                        <Link
                          to={`/people/${aj.judgeId}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-2 inline-flex min-h-[44px] items-center text-sm font-medium text-primary underline"
                        >
                          Open judge record to add a qualification
                        </Link>
                      )}
                      <JudgeAffiliation judgeId={aj.judgeId} />
                    </div>
                  </JudgeLine>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {judges.length > 0 && others.length === 0 && (
        <p className="text-sm text-muted-foreground">Every qualified judge is on this show.</p>
      )}

      {others.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-sm font-semibold">
            Add judges qualified for {organization} shows ({others.length})
          </h4>
          <Input
            ref={searchRef}
            type="search"
            aria-label="Search by name or number"
            placeholder="Search by name or number…"
            value={search}
            onChange={event => setSearch(event.target.value)}
          />
          {matches.length > 0 ? (
            <div className="max-h-80 divide-y divide-border overflow-y-auto rounded-xl border bg-muted/30">
              {matches.map(judge => (
                <JudgeLine
                  key={judge.id}
                  id={judge.id}
                  name={judge.name}
                  detail={judge.credential}
                  extra={judge.disciplines}
                  checked={false}
                  onToggle={toggle(judge.id, judge.name)}
                />
              ))}
            </div>
          ) : (
            <p role="status" className="text-sm text-muted-foreground">
              {matchIsOnShow
                ? 'Already on this show, listed above.'
                : `No ${organization} judge matches “${search.trim()}”.`}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
