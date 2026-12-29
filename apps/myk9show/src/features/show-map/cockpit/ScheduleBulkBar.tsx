import { useMemo, useState } from 'react';
import { UserCheck, Users } from 'lucide-react';

import { ClassBulkActionsBar, type ClassBarItem } from '@/components/classes/ClassBulkActionsBar';
import { useClassBulkActions } from '@/components/classes/useClassBulkActions';
import { BulkBarButton } from '@/components/list-toolkit';

import { isJudgeLocked } from './judgeView/useScheduleJudgeAssign';
import { BulkStewardDialog } from './BulkStewardDialog';
import { bulkStewardTargets } from './bulkStewardModel';
import type { ScheduleClassSelection } from './useScheduleClassSelection';
import type {
  SecretaryCockpitClass,
  SecretaryCockpitModel,
  ScheduledClassModel,
} from './secretaryCockpitTypes';

/**
 * Select classes' bulk bar on the show home's schedule (MYK9-1324): the Setup table's bar
 * (Change status, Delete, Export) plus Assign judge, over the classes ticked in one trial.
 * Assign steward (MYK9-2328) puts one volunteer in one ring job across them.
 */
export function ScheduleBulkBar({
  showId,
  model,
  classes,
  selection,
  onAssignJudges,
}: {
  showId: string;
  model: SecretaryCockpitModel;
  classes: readonly SecretaryCockpitClass[];
  selection: ScheduleClassSelection;
  /** Opens the Assign judges panel with the ticked classes. */
  onAssignJudges: (classIds: readonly string[]) => void;
}) {
  const classesById = useMemo(
    () =>
      new Map(
        classes.map(cls => [cls.id, { id: cls.id, name: cls.name, status: cls.status ?? null }])
      ),
    [classes]
  );
  const { bulkBusy, handleBulkStatusChange } = useClassBulkActions({ classesById });
  const [stewardOpen, setStewardOpen] = useState(false);

  const group = model.trialGroups.find(item => item.trialId === selection.selection.trialId);
  const scheduledById = new Map<string, ScheduledClassModel>(
    (group?.classes ?? []).map(cls => [cls.id, cls])
  );
  const sourceById = new Map(classes.map(cls => [cls.id, cls]));
  const picked = selection.selection.classIds.flatMap(id => {
    const source = sourceById.get(id);
    const scheduled = scheduledById.get(id);
    return source && scheduled ? [{ source, scheduled }] : [];
  });

  const barItems: ClassBarItem[] = picked.map(({ source }) => ({
    id: source.id,
    name: source.name,
    status: source.status ?? null,
    trialId: source.trialId,
    trialLabel: group?.label,
    element: source.element ?? null,
    level: source.level ?? null,
    section: source.section ?? null,
    judgeName: source.judgeName ?? null,
    entryCount: source.entryCount ?? null,
    time: source.scheduledStart ?? null,
  }));
  const openCount = picked.filter(({ source }) => !isJudgeLocked(source)).length;
  const { targets: stewardTargets, label: stewardLabel } = bulkStewardTargets(
    picked.map(({ source }) => source)
  );
  const judgeLabel =
    openCount === picked.length
      ? 'Assign judge'
      : `Assign judge (${openCount} of ${picked.length})`;

  return (
    <ClassBulkActionsBar
      selectedClasses={barItems}
      bulkBusy={bulkBusy}
      context={{ showId }}
      trialLabel={group?.label}
      onBulkStatusChange={handleBulkStatusChange}
      onClear={selection.clear}
      extraActions={
        <>
          <BulkBarButton
            onClick={() => onAssignJudges(picked.map(({ source }) => source.id))}
            icon={<UserCheck className="h-4 w-4" aria-hidden="true" />}
            disabled={bulkBusy || openCount === 0}
          >
            {judgeLabel}
          </BulkBarButton>
          <BulkBarButton
            onClick={() => setStewardOpen(true)}
            icon={<Users className="h-4 w-4" aria-hidden="true" />}
            disabled={bulkBusy || stewardTargets.length === 0}
          >
            {stewardLabel}
          </BulkBarButton>
          {stewardOpen && (
            <BulkStewardDialog
              showId={showId}
              classes={stewardTargets}
              open
              onOpenChange={setStewardOpen}
            />
          )}
        </>
      }
    />
  );
}
