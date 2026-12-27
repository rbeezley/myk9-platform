/**
 * MYK9-3666: what the staff Payment step asks again before Submit, with the inputs the save uses.
 * Something can have changed since Classes: a dog taken out here leaves room for one on the
 * waitlist, the internet goes, or a dog edited here is still being sent.
 */
import { useEffect, useMemo } from 'react';
import { useEntryAvailability } from '@/components/shows/RegistrationWorkflow/useEntryAvailability';
import type { WorkflowMode } from '@/components/shows/RegistrationWorkflow/RegistrationWorkflow.types';
import type { StaffEntryAttemptRef } from '@/features/registration/staffEntryAttempt';
import { useClassAvailability } from '@/hooks/useClassAvailability';
import type { ClassSelectionData, PaymentMethod } from '@/types/show-registration-types';
import type { SubmitPaymentStepContext } from './submitPaymentStep';
import { needsServerReason, sendUnsentDogs } from './saveEntryOnDevice';

interface PaymentStepChecksParams {
  showId: string | undefined;
  workflowMode: WorkflowMode;
  onPaymentStep: boolean;
  drawEntry: boolean;
  classSelections: ClassSelectionData[];
  selectedDogs: string[];
  /** The method in force; undefined when nothing is to be paid. */
  paymentMethod: PaymentMethod | undefined;
  savesOnDevice: boolean;
  /** Read when the wizard renders again after a press of Submit. */
  entryAttempt: StaffEntryAttemptRef;
  triggerSync: SubmitPaymentStepContext['triggerSync'];
}

export function usePaymentStepChecks({
  showId,
  workflowMode,
  onPaymentStep,
  drawEntry,
  classSelections,
  selectedDogs,
  paymentMethod,
  savesOnDevice,
  entryAttempt,
  triggerSync,
}: PaymentStepChecksParams) {
  // An entry that may already be saved is only ever sent again as it was: its own dogs may be what
  // fills the class now, and a changed copy would be refused.
  const mayBeSaved = entryAttempt.current?.mayBeSaved === true;
  const active =
    workflowMode !== 'exhibitor' && onPaymentStep && !drawEntry && !!showId && !mayBeSaved;
  const { classes } = useClassAvailability(showId, { enabled: active });
  const selections = useMemo(
    () => classSelections.filter(selection => selectedDogs.includes(selection.dogId)),
    [classSelections, selectedDogs]
  );
  const classIds = useMemo(
    () => [...new Set(selections.flatMap(s => s.selectedClasses.map(cls => cls.classId)))],
    [selections]
  );
  const { fullChoiceUnanswered, dogUnsent } = useEntryAvailability({
    showId: showId ?? '',
    classIds,
    classes,
    classSelections: selections,
    selectedDogs,
    staff: active,
    drawEntry,
  });
  // Submit waits for the dog, so start sending it rather than wait for the next pass.
  useEffect(() => {
    if (dogUnsent && showId) void sendUnsentDogs({ showId, triggerSync }, selections);
  }, [dogUnsent, showId, triggerSync, selections]);

  return {
    fullChoiceUnanswered,
    needsServerReason:
      active && (savesOnDevice || dogUnsent)
        ? needsServerReason(paymentMethod, selections, savesOnDevice)
        : null,
  };
}
