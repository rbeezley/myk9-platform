import { resolveConfiguredRegistryId } from '@/features/registries';
import type { ClassSelectionData } from '@/types/show-registration-types';

const ALERT_LEVELS = new Set(['master', 'elite']);

/**
 * MYK9-3828: the dogs this entry should ask for an alert. UKC Nosework has the handler list it
 * on the entry form for Master and Elite classes.
 */
export function dogsAskedForAlert(
  selections: readonly ClassSelectionData[],
  trials: readonly { id: string; registryId?: string | null | undefined }[],
  levelByClassId: ReadonlyMap<string, { level?: string | null | undefined }>
): string[] {
  const ukcTrials = new Set(
    trials.filter(t => resolveConfiguredRegistryId(t.registryId) === 'UKC').map(t => t.id)
  );
  const dogIds = selections
    .filter(selection => ukcTrials.has(selection.trialId))
    .filter(selection =>
      selection.selectedClasses.some(({ classId }) =>
        ALERT_LEVELS.has(levelByClassId.get(classId)?.level?.trim().toLowerCase() ?? '')
      )
    )
    .map(selection => selection.dogId);
  return [...new Set(dogIds)];
}
