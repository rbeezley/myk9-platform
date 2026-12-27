import { ChevronDown } from 'lucide-react';

import { UNASSIGNED_JUDGE_VALUE } from '@/components/classes/ClassJudgeSelect';
import type { JudgeListStatus } from '@/components/classes/useClassJudgeAssignment';
import { FloatingBulkBar } from '@/components/list-toolkit/FloatingBulkBar';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { AssignedJudgeName } from '@/services/database/judges';
import { cn } from '@/lib/utils';

import { formatWeekdayLong, formatWeekdayShort } from '@/lib/format/dates';
import type { SecretaryCockpitClass } from '../secretaryCockpitTypes';

import { entryCountText } from '../EntryLimitBar';
import type { JudgeView } from './useJudgeView';
import { isJudgeLocked, useScheduleJudgeAssign } from './useScheduleJudgeAssign';

/**
 * The judge view's bar (MYK9-3662): give the ticked classes, across trials, to one judge. Each
 * judge shows what their affected days would then hold; past the limit warns, never blocks.
 */
export function JudgeAssignBar({
  showId,
  classes,
  view,
  availableJudges,
  judgeListStatus,
  judgeNamesFor,
}: {
  showId: string;
  classes: readonly SecretaryCockpitClass[];
  view: JudgeView;
  availableJudges: ReadonlyArray<{ id: string; name: string }>;
  judgeListStatus: JudgeListStatus;
  judgeNamesFor: (judgeId: string) => AssignedJudgeName | undefined;
}) {
  const judge = useScheduleJudgeAssign(showId, classes, judgeNamesFor);
  const { selection } = view;
  const picked = [...selection.picked].flatMap(id => view.sourceById.get(id) ?? []);
  const targets = picked.map(cls => ({
    id: cls.id,
    trialId: cls.trialId,
    name: cls.name,
    locked: isJudgeLocked(cls),
  }));
  const open = picked.filter((_, index) => !targets[index]!.locked);
  const openCount = open.length;
  const moving = selection.mode?.kind === 'move';
  const verb = moving ? 'Move to judge' : 'Assign judge';
  const count = `${openCount} ${openCount === 1 ? 'class' : 'classes'}`;
  const days = [...new Set(open.flatMap(cls => view.dateByTrial.get(cls.trialId) ?? []))].sort();
  // Moving: the judge they all come from is not somewhere to move them.
  const from = selection.mode?.kind === 'move' ? selection.mode.sourceJudgeId : null;
  const source = picked.every(cls => cls.judgeId === from) ? from : null;

  const assign = async (judgeId: string) => {
    if (await judge.assign(targets, judgeId)) selection.cancel();
  };

  const projected = (judgeId: string) =>
    days.map(date => {
      const added = open
        .filter(cls => view.dateByTrial.get(cls.trialId) === date)
        .map(cls => cls.id);
      const load = view.load(judgeId, date, view.classIdsFor(judgeId, date), added);
      return {
        date,
        over: load.over > 0,
        text: `${days.length > 1 ? `${formatWeekdayShort(date)} ` : ''}${entryCountText(load.entries, load.limit)}${
          load.over > 0 ? ` · ${load.over} over` : ''
        }`,
      };
    });

  return (
    <>
      {picked.length === 0 && (
        <div role="status" className="flex flex-wrap items-center gap-3 text-sm">
          <span>
            Tick the classes to {moving ? 'move' : 'give a judge'}. They can be in different trials.
          </span>
          <Button type="button" variant="outline" className="min-h-11" onClick={selection.cancel}>
            Cancel
          </Button>
        </div>
      )}
      <FloatingBulkBar
        count={picked.length}
        noun={['class', 'classes']}
        onClear={selection.cancel}
        busy={judge.busy}
      >
        <DropdownMenu>
          <DropdownMenuTrigger asChild nativeButton>
            <Button type="button" className="min-h-11" disabled={judge.busy || openCount === 0}>
              {openCount === picked.length ? verb : `${verb} (${openCount} of ${picked.length})`}
              <ChevronDown className="ml-1 h-4 w-4" aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="center" className="w-80 max-w-[calc(100vw-2rem)]">
            <DropdownMenuGroup>
              <DropdownMenuLabel className="flex justify-between gap-3 text-xs font-medium text-muted-foreground">
                <span>
                  {moving ? 'Move' : 'Assign'} {count} to
                </span>
                <span>
                  {days.length === 1 ? `${formatWeekdayLong(days[0]!)} after move` : 'After move'}
                </span>
              </DropdownMenuLabel>
              {judgeListStatus !== 'ready' && (
                <DropdownMenuItem disabled className="min-h-11">
                  {judgeListStatus === 'loading'
                    ? 'Loading judges…'
                    : "Judges can't load right now"}
                </DropdownMenuItem>
              )}
              {availableJudges
                .filter(item => item.id !== source)
                .map(item => (
                  <DropdownMenuItem
                    key={item.id}
                    className="min-h-11 flex-wrap items-center justify-between gap-x-3"
                    onClick={() => void assign(item.id)}
                  >
                    <span className="min-w-0 break-words">{item.name}</span>
                    <span className="ml-auto flex flex-col items-end text-xs">
                      {projected(item.id).map(day => (
                        <span
                          key={day.date}
                          className={cn(
                            'whitespace-nowrap',
                            day.over ? 'font-semibold text-destructive' : 'text-muted-foreground'
                          )}
                        >
                          {day.text}
                        </span>
                      ))}
                    </span>
                  </DropdownMenuItem>
                ))}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="min-h-11"
              onClick={() => void assign(UNASSIGNED_JUDGE_VALUE)}
            >
              Unassigned
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </FloatingBulkBar>
    </>
  );
}
