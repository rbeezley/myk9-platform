import type { ReactNode } from 'react';

import type { ClassEntryBreakdown } from '@/features/entry-operations/classEntryBreakdown';

import type { SecretaryCockpitSnapshot } from '../secretaryCockpitTypes';

import { GroupBySwitch } from './GroupBySwitch';
import { JudgeGroupCard } from './JudgeGroupCard';
import type { JudgeView } from './useJudgeView';
import type { AssignJudgesRequest } from '../assignJudges/assignJudgesTypes';

/** The judge view's two places on the schedule: the switch and the judge cards. */
export function judgeScheduleParts({
  view,
  snapshot,
  canManageShow,
  focusedClassId,
  onFocusClass,
  inlineFocusedContent,
  entryBreakdownByClassId,
  onGroupByChange,
  onPrint,
  onAssign,
}: {
  view: JudgeView;
  snapshot: SecretaryCockpitSnapshot;
  canManageShow: boolean;
  focusedClassId: string | undefined;
  onFocusClass: (classId: string) => void;
  inlineFocusedContent: ReactNode;
  entryBreakdownByClassId: ReadonlyMap<string, ClassEntryBreakdown> | undefined;
  onGroupByChange: (groupBy: 'trial' | 'judge') => void;
  onPrint: (trialId: string, classIds: readonly string[]) => void;
  onAssign: (request: AssignJudgesRequest) => void;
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
            onAssign={onAssign}
          />
        ))
      : undefined,
  };
}
