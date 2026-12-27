import type { ReactNode } from 'react';

import type { useClassJudgeAssignment } from '@/components/classes/useClassJudgeAssignment';
import type { ClassEntryBreakdown } from '@/features/entry-operations/classEntryBreakdown';

import type { SecretaryCockpitSnapshot } from '../secretaryCockpitTypes';

import { GroupBySwitch } from './GroupBySwitch';
import { JudgeAssignBar } from './JudgeAssignBar';
import { JudgeGroupCard } from './JudgeGroupCard';
import type { JudgeView } from './useJudgeView';

/** The judge view's three places on the schedule: the switch, the judge cards and the bar. */
export function judgeScheduleParts({
  view,
  snapshot,
  judges,
  canManageShow,
  focusedClassId,
  onFocusClass,
  inlineFocusedContent,
  entryBreakdownByClassId,
  onGroupByChange,
  onPrint,
}: {
  view: JudgeView;
  snapshot: SecretaryCockpitSnapshot;
  judges: ReturnType<typeof useClassJudgeAssignment>;
  canManageShow: boolean;
  focusedClassId: string | undefined;
  onFocusClass: (classId: string) => void;
  inlineFocusedContent: ReactNode;
  entryBreakdownByClassId: ReadonlyMap<string, ClassEntryBreakdown> | undefined;
  onGroupByChange: (groupBy: 'trial' | 'judge') => void;
  onPrint: (trialId: string, classIds: readonly string[]) => void;
}) {
  return {
    grouping: (
      <GroupBySwitch groupBy={view.enabled ? 'judge' : 'trial'} onChange={onGroupByChange} />
    ),
    groups: view.enabled
      ? view.groups.map(group => (
          <JudgeGroupCard
            key={group.key}
            showId={snapshot.showId}
            group={group}
            view={view}
            canManageShow={canManageShow}
            focusedClassId={focusedClassId}
            onFocusClass={onFocusClass}
            inlineFocusedContent={inlineFocusedContent}
            entryBreakdownByClassId={entryBreakdownByClassId}
            onPrint={onPrint}
          />
        ))
      : undefined,
    // Stays mounted in the view, so a toast's "Retry failed" still reads fresh classes.
    bar:
      view.enabled && canManageShow ? (
        <JudgeAssignBar
          showId={snapshot.showId}
          classes={snapshot.classes}
          view={view}
          availableJudges={judges.availableJudges}
          judgeListStatus={judges.judgeListStatus}
          judgeNamesFor={judges.judgeNamesFor}
        />
      ) : null,
  };
}
