import type { EntrySubmissionOutcome } from '@/services/database/entries';
import type { HandledDraftClass } from '@/hooks/pruneFiledDogsFromDraft';
import type { ClassSelectionData } from '@/types/show-registration-types';

export function buildOfflineLateEntryRegistrationNumber(entryIds: string[]): string {
  const token = entryIds[0]
    ?.replace(/[^a-z0-9]/gi, '')
    .slice(0, 8)
    .toUpperCase();
  return token ? `LOCAL-${token}` : 'LOCAL-PENDING';
}

export function handledClasses(
  selections: ClassSelectionData[],
  outcomes?: EntrySubmissionOutcome[]
): HandledDraftClass[] {
  if (outcomes) {
    // Outcomes do not include trialId. If the same dog/class pair was filed
    // in one trial and denied in another, keep both local lines for recovery.
    const deniedPairs = new Set(
      outcomes
        .filter(outcome => outcome.outcome === 'denied')
        .map(({ dogId, classId }) => `${dogId}|${classId}`)
    );
    return outcomes
      .filter(outcome => outcome.outcome !== 'denied')
      .filter(({ dogId, classId }) => !deniedPairs.has(`${dogId}|${classId}`))
      .map(({ dogId, classId }) => ({ dogId, classId }));
  }
  return selections.flatMap(selection =>
    selection.selectedClasses.map(({ classId }) => ({ dogId: selection.dogId, classId }))
  );
}
