// INTENT: assigning judges happens in one panel that opens on top of whatever asked for it
// (Edit show, Show Desk), so nobody has to notice that the page behind them changed mode.
import { useMemo, useState } from 'react';
import { toast } from 'sonner';

import { SlideOverPanel } from '@/components/panels/SlideOverPanel';
import { UNASSIGNED_JUDGE_VALUE } from '@/components/classes/ClassJudgeSelect';
import { useClassJudgeAssignment } from '@/components/classes/useClassJudgeAssignment';
import { Button } from '@/components/ui/button';
import { toListedJudges } from '@/features/judges/listedJudges';
import { formatWeekdayShort } from '@/lib/format/dates';
import { saveShowJudgeChanges } from '@/services/database/judges';
import { countLabel } from '@/utils/pluralize';

import { entryCountText } from '../EntryLimitBar';
import { useJudgeDayLoads } from '../judgeView/useJudgeDayLoads';
import { isJudgeLocked, useScheduleJudgeAssign } from '../judgeView/useScheduleJudgeAssign';

import { AssignJudgesChooser, type ChooserJudge } from './AssignJudgesChooser';
import { AssignJudgesClassList } from './AssignJudgesClassList';
import type { AssignJudgesRequest } from './assignJudgesTypes';
import { useAssignJudgesData } from './useAssignJudgesData';
import { useShowJudgeIds } from './useShowJudgeIds';

/** Mounted only while open, so each opening starts from what its caller asked for. */
export function AssignJudgesPanel({
  showId,
  showName,
  request,
  onClose,
}: {
  showId: string;
  showName?: string | undefined;
  request: AssignJudgesRequest;
  onClose: () => void;
}) {
  const data = useAssignJudgesData(showId);
  const assignment = useClassJudgeAssignment(showId, true, 'when-stale');
  const onShow = useShowJudgeIds(showId);
  const [filter, setFilter] = useState(request.filter ?? 'all');
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set(request.classIds));
  const [picked, setPicked] = useState<string | null>(null);
  const [added, setAdded] = useState<readonly string[]>([]);

  const classes = useMemo(() => data.trials.flatMap(trial => trial.classes), [data.trials]);
  const judge = useScheduleJudgeAssign(showId, classes, assignment.judgeNamesFor);
  const { load, classIdsFor, dateByTrial } = useJudgeDayLoads({
    showId,
    enabled: true,
    classes,
    trials: data.trials,
  });

  const unassigned = classes.filter(cls => !cls.judgeId && !cls.judgeName);
  const shown =
    filter === 'all'
      ? data.trials
      : data.trials
          .map(trial => ({
            ...trial,
            classes: trial.classes.filter(cls => !cls.judgeId && !cls.judgeName),
          }))
          .filter(trial => trial.classes.length > 0);
  // Only rows on screen are assigned: a tick the filter hides does nothing.
  const targets = shown
    .flatMap(trial => trial.classes)
    .filter(cls => ticked.has(cls.id) && !isJudgeLocked(cls));

  const listed = useMemo(
    () => toListedJudges(assignment.judges ?? [], assignment.showOrganization),
    [assignment.judges, assignment.showOrganization]
  );
  const onThisShow = new Set([
    ...(onShow.data ?? []),
    ...classes.flatMap(cls => cls.judgeId ?? []),
    ...(request.extraJudges ?? []).map(extra => extra.judgeId),
    ...added,
  ]);
  const days = [
    ...new Set(
      (targets.length > 0 ? targets : classes).flatMap(cls => dateByTrial.get(cls.trialId) ?? [])
    ),
  ].sort();
  const chooserJudges: ChooserJudge[] = assignment.availableJudges
    .filter(option => onThisShow.has(option.id))
    .map(option => ({
      id: option.id,
      name: option.name,
      figures: days.map(date => {
        const adding = targets
          .filter(cls => dateByTrial.get(cls.trialId) === date)
          .map(cls => cls.id);
        const day = load(option.id, date, classIdsFor(option.id, date), adding);
        const text =
          day.entries === null ? 'entries not loaded' : entryCountText(day.entries, day.limit);
        const over = day.over > 0 ? `, ${day.over} over` : '';
        return { text: `${text} ${formatWeekdayShort(date)}${over}`, over: day.over > 0 };
      }),
    }));

  const canRemove = targets.some(cls => cls.judgeId || cls.judgeName);
  const removing = picked === UNASSIGNED_JUDGE_VALUE;
  const choice = removing && !canRemove ? null : picked;
  const count = countLabel(targets.length, 'class', 'classes');
  const buttonLabel =
    targets.length === 0
      ? 'Tick classes to assign'
      : choice === UNASSIGNED_JUDGE_VALUE
        ? `Remove judge from ${count}`
        : `Assign judge to ${count}`;

  const assign = async () => {
    if (!choice) return;
    // A judge new to the show joins it first, as ticking them in Edit show would.
    if (choice !== UNASSIGNED_JUDGE_VALUE && !(onShow.data ?? []).includes(choice)) {
      try {
        await saveShowJudgeChanges(showId, [], [{ judgeId: choice }]);
      } catch {
        toast.error('Could not add the judge to the show. Nothing was assigned.');
        return;
      }
      const judgeName = assignment.availableJudges.find(option => option.id === choice)?.name;
      request.onJudgeAdded?.({ judgeId: choice, judgeName: judgeName ?? '' });
    }
    const done = await judge.assign(
      targets.map(cls => ({ id: cls.id, trialId: cls.trialId, name: cls.name, locked: false })),
      choice
    );
    if (done) setTicked(new Set());
  };

  const tick = (classIds: readonly string[], checked: boolean) =>
    setTicked(current => {
      const next = new Set(current);
      for (const id of classIds) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });

  return (
    <SlideOverPanel
      open
      portal
      onClose={onClose}
      title="Assign judges"
      {...(showName !== undefined && { subtitle: showName })}
      size="lg"
      footer={
        <div className="w-full space-y-3">
          <div>
            <p className="mb-1 text-sm font-semibold">
              {targets.length === 0 ? 'Judge' : `Judge for the ${count} ticked`}
            </p>
            <AssignJudgesChooser
              judges={chooserJudges}
              others={listed.filter(option => !onThisShow.has(option.id))}
              status={assignment.judgeListStatus}
              picked={choice}
              removeValue={UNASSIGNED_JUDGE_VALUE}
              canRemove={canRemove}
              onPick={setPicked}
              onAdd={id => {
                setAdded(current => [...current, id]);
                setPicked(id);
              }}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="touch" onClick={onClose}>
              Close
            </Button>
            <Button
              size="touch"
              className="flex-1 sm:flex-none"
              disabled={!choice || targets.length === 0 || judge.busy}
              onClick={() => void assign()}
            >
              {buttonLabel}
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4 p-4">
        {data.loading ? (
          <p role="status">Loading classes…</p>
        ) : data.failed ? (
          <div role="alert" className="space-y-2">
            <p>The classes could not be loaded.</p>
            <Button variant="outline" size="touch" onClick={() => void data.retry()}>
              Try again
            </Button>
          </div>
        ) : classes.length === 0 ? (
          <p>This show has no classes yet.</p>
        ) : (
          <>
            <p className="text-base">
              Tick classes, pick a judge at the bottom, then press Assign.
            </p>
            <div className="flex gap-2">
              <Button
                variant={filter === 'all' ? 'default' : 'outline'}
                size="sm"
                className="min-h-11"
                aria-pressed={filter === 'all'}
                onClick={() => setFilter('all')}
              >
                All classes ({classes.length})
              </Button>
              <Button
                variant={filter === 'unassigned' ? 'default' : 'outline'}
                size="sm"
                className="min-h-11"
                aria-pressed={filter === 'unassigned'}
                onClick={() => setFilter('unassigned')}
              >
                No judge yet ({unassigned.length})
              </Button>
            </div>
            {filter === 'unassigned' && unassigned.length === 0 && <p>Every class has a judge.</p>}
            <AssignJudgesClassList trials={shown} ticked={ticked} onTick={tick} />
          </>
        )}
      </div>
    </SlideOverPanel>
  );
}
