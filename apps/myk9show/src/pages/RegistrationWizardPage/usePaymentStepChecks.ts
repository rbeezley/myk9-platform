/**
 * MYK9-3666: what the Payment step asks again before Submit, with the inputs the save uses.
 * Something can have changed since Classes: a dog taken out here leaves room for one on the
 * waitlist, the internet goes, or a dog edited here is still being sent.
 */
import { useEffect, useMemo } from 'react';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { useEntryAvailability } from '@/components/shows/RegistrationWorkflow/useEntryAvailability';
import type { WorkflowMode } from '@/components/shows/RegistrationWorkflow/RegistrationWorkflow.types';
import type { StaffEntryAttemptRef } from '@/features/registration/staffEntryAttempt';
import { useClassAvailability } from '@/hooks/useClassAvailability';
import type { ClassSelectionData, PaymentMethod } from '@/types/show-registration-types';
import type { SubmitPaymentStepContext } from './submitPaymentStep';
import { needsServerReason, sendUnsentDogs } from './saveEntryOnDevice';

export const CARD_OFFLINE_REASON = "You're offline. Paying by card needs a connection.";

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
  // An exhibitor's card payment opens Stripe, so Pay waits for a connection and says so.
  const online = useIsOnline();
  const cardOffline =
    !online && onPaymentStep && workflowMode === 'exhibitor' && paymentMethod === 'credit_card';
  const active =
    workflowMode !== 'exhibitor' && onPaymentStep && !drawEntry && !!showId && !mayBeSaved;
  const { classes } = useClassAvailability(showId, { enabled: active });
  const selections = useMemo(
    () =>
      classSelections.filter(
        ({ dogId, selectedClasses }) => selectedDogs.includes(dogId) && selectedClasses.length > 0
      ),
    [classSelections, selectedDogs]
  );
  // A dog whose last class was taken out here is still ticked, but it is not in the entry.
  const enteredDogs = useMemo(() => [...new Set(selections.map(s => s.dogId))], [selections]);
  const classIds = useMemo(
    () => [...new Set(selections.flatMap(s => s.selectedClasses.map(cls => cls.classId)))],
    [selections]
  );
  const { fullChoiceUnanswered, dogUnsent, staffCountsRefreshing } = useEntryAvailability({
    showId: showId ?? '',
    classIds,
    classes,
    classSelections: selections,
    selectedDogs: enteredDogs,
    staff: active,
    drawEntry,
  });
  // Submit waits for the dog, so start sending it rather than wait for the next pass.
  useEffect(() => {
    if (dogUnsent && showId) void sendUnsentDogs({ showId, triggerSync }, selections);
  }, [dogUnsent, showId, triggerSync, selections]);

  return {
    fullChoiceUnanswered,
    checkingClasses: active && staffCountsRefreshing,
    needsServerReason: cardOffline
      ? CARD_OFFLINE_REASON
      : active && (savesOnDevice || dogUnsent)
        ? needsServerReason(paymentMethod, selections, savesOnDevice)
        : null,
  };
}
