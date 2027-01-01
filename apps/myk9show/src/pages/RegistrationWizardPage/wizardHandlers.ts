/**
 * createWizardHandlers — the behavior half of the registration wizard.
 *
 * Pure factory (not a hook): given the state hook's return value, it builds the
 * action handlers that close over those setters/refs. Keeping them here rather
 * than inline in the hook keeps both files under the 500-line ceiling and puts
 * all of the "what happens when the user clicks" logic in one place.
 *
 * Submission behavior (`submitPaymentStep`, last-step navigation) is deliberately
 * left identical to the pre-refactor page — only its location changed.
 */

import { notifications } from '@/lib/notifications';
import { logger } from '@/services/LoggingService';
import { ensureError } from '@myk9/core';
import { useCartStore } from '@/store/cartStore';
import { openCartForPay } from '@/store/cartStore.payOpener';
import {
  PaymentStatus,
  EntryStatus,
  type ClassSelectionData,
  type HandlerInfo,
  type PaymentMethod,
  type PaymentDetails,
} from '@/types/show-registration-types';
import type { StepId } from '@/components/shows/RegistrationWorkflow/RegistrationWorkflow.types';
import { resolveReturnFormKey } from '@/features/registration/entryExhibitorContext';
import { selectedDogsOwner } from '@/features/registration/selectedDogsOwner';
import {
  pruneClassSelections,
  pruneDeferredPairKeys,
  pruneHandlerAssignments,
} from './pruneDeselectedDogs';
import {
  dropDeselectedDogFailedMessage,
  dropDeselectedDogsFromCart,
} from './dropDeselectedDogsFromCart';
import { resolveRegistrationCompletionPath } from '../RegistrationWizardPage.routes';
import { invalidateAccountTodayEntries } from '@/features/show-today/accountTodayEntriesKey';
import { submitPaymentStep } from './submitPaymentStep';
import { DEVICE_ENTRY_NUMBER_PREFIX } from './submitPaymentStep.helpers';
import { noEntriesAddedMessage } from './noEntriesAddedMessage';
import { defaultPaymentForMode, type RegistrationWizardState } from './useRegistrationWizardState';
import type { SavedDraft } from '@/hooks/useDraftPersistence';

export function createWizardHandlers(state: RegistrationWizardState) {
  const {
    showId,
    userId,
    queryClient,
    navigate,
    exitTarget,
    canAssignArmbands,
    canRecordDeskPayment,
    exhibitorProfile,
    triggerSync,
    dogs,
    dogsReady,
    pendingDraftRegistrationRef,
    activateDraft,
    deactivateDraft,
    classes,
    currentShow,
    clearCart,
    ensureCart,
    addItem,
    abandonCart,
    submitRegistration,
    currentRegistration,
    updateShowRegistration,
    storeUpdatePaymentStatus,
    storeUpdateEntryStatus,
    currentWorkflowMode,
    currentWorkflowConfig,
    entryWindowTimezone,
    entryWindowTimezoneReady,
    entryWindowTimezoneUnavailable,
    currentStep,
    setCurrentStep,
    setStepCompletionState,
    registrationData,
    setRegistrationData,
    setClassSelections,
    setHandlerAssignments,
    setHandlerClashDeferred,
    registrationId,
    setRegistrationNumber,
    paymentStatus,
    setPaymentStatus,
    setEntryStatus,
    setArmbandAssignments,
    setEntryOutcomes,
    setCreatedEntryOutcomes,
    paymentDetailsRef,
    setStaffChargesJuniorFee,
    setReceivedMethod,
    juniorHandlerDogIds,
    setJuniorHandlerDogs,
    setIsSubmitting,
    setAgreedToEntryAgreement,
    submittingRef,
    mountedRef,
    discardDraftsWithoutFinalSave,
    currentStepId,
    completedSteps,
    fullChoiceUnanswered,
    ownerResolution,
    canProceed,
    isLastStep,
    isStepCompleted,
    markStepComplete,
  } = state;

  // Navigation handlers
  const handleExit = () => {
    // Destination + label come from one resolver (resolveRegistrationExit) so
    // the button copy can never claim a place the navigation doesn't go.
    if (exitTarget.path) {
      navigate(exitTarget.path);
      return;
    }
    navigate(-1);
  };

  const handleNext = async () => {
    if (submittingRef.current || !canProceed()) return;

    // On the last step, complete registration and navigate away
    if (isLastStep) {
      markStepComplete(currentStep);
      const noEntriesMessage = noEntriesAddedMessage(state.entryOutcomes);
      if (noEntriesMessage) {
        notifications.info(noEntriesMessage);
      } else if (!state.drawFiled) {
        // MYK9-3408: a draw request is not an entry yet, and its receipt already said so.
        notifications.success(
          state.registrationNumber?.startsWith(DEVICE_ENTRY_NUMBER_PREFIX)
            ? 'Entry saved on this device. It uploads on its own once you are online.'
            : 'Entry submitted successfully'
        );
      }
      navigate(
        resolveRegistrationCompletionPath(
          showId,
          state.isInsideSidebar,
          resolveReturnFormKey({
            returnFormKey: state.returnFormKey,
            exhibitorId: state.returnExhibitorId,
            ownerId: ownerResolution.ok ? ownerResolution.ownerId : undefined,
          })
        )
      );
      return;
    }

    // On the payment step a missing registration means there is nothing to
    // submit. Falling through to the generic advance below would mark the step
    // complete and show the Receipt for an entry that was never written — the
    // worst possible silent failure on this page. Say so and stay put.
    if (currentStepId === 'payment' && !(registrationId && currentRegistration)) {
      notifications.error(
        'We could not find this entry to submit. Go back to the dog step and reselect your dogs, then try again.'
      );
      return;
    }

    if (currentStepId === 'payment' && registrationId && currentRegistration) {
      // Both submit paths run through here — the online RPC submission and the
      // offline desk writer — so one guard covers both. The Next button is
      // already disabled by `proceedBlockedReason`, but a rehydrated wizard can
      // mount straight onto Payment and this handler reads the zone from the
      // render it was built in, so the click has to be refused too (MYK9-642
      // L-F1). Never submit a fee derived from the fallback zone.
      if (!entryWindowTimezoneReady) {
        notifications.error(
          entryWindowTimezoneUnavailable
            ? 'We could not load this show\u2019s details, so we cannot work out the entry fee. Check your connection, then restart the app.'
            : 'Still loading this show. Wait a moment and try again \u2014 the entry fee depends on the show timezone.'
        );
        return;
      }

      if (!currentShow) {
        notifications.error('Show not found. Please go back and try again.');
        return;
      }
      // submittingRef is the in-flight guard read at the top of handleNext;
      // it's owned here so it resets on every path. setIsSubmitting (the
      // mounted-gated spinner flag) is owned by submitPaymentStep. MYK9-1964:
      // it stays set while Stripe's page loads, so a second press cannot
      // refill the cart that page is about to charge.
      submittingRef.current = true;
      let leavingForStripe = false;
      try {
        leavingForStripe = await submitPaymentStep({
          showId,
          userId,
          registrationId,
          previousStatus: currentRegistration.status,
          entryAttempt: state.entryAttemptRef,
          currentWorkflowMode,
          paymentMethod: registrationData.paymentMethod,
          waitlistOnly: state.waitlistOnly,
          recordWaiverAcceptances: state.recordAcceptances,
          followHostingClub: state.followClub.record,
          refreshWaivers: state.clubWaivers.refresh,
          drawEntry: state.drawEntry,
          selectedDogIds: new Set(registrationData.selectedDogs),
          refreshCapacity: () => void state.refetchClassAvailability(),
          paymentStatus,
          paymentDetails: paymentDetailsRef.current,
          deskFormHeldBeforeSubmit: typeof state.formHeldCents === 'number',
          setDeskFormOutcome: state.setDeskFormOutcome,
          setStaffCardRequest: state.setStaffCardRequest,
          ownerResolution,
          exhibitorProfileId: exhibitorProfile?.id ?? '',
          classSelections: state.classSelections,
          handlerAssignments: state.handlerAssignments,
          classes,
          canAssignArmbands,
          canRecordDeskPayment,
          showFeeInfo: {
            // Blank stays blank, as the class step and the server read it (MYK9-3098).
            preEntryFee: currentShow.preEntryFee ?? '',
            dayOfShowFee: currentShow.dayOfShowFee,
            juniorHandlerFee: currentShow.juniorHandlerFee,
            startDate: currentShow.startDate,
            earlyDiscountEndsOn: currentShow.earlyDiscountEndsOn,
            entryOpenDate: currentShow.entryOpenDate,
            entryCloseDate: currentShow.entryCloseDate,
            entryOpenTime: currentShow.entryOpenTime,
            entryCloseTime: currentShow.entryCloseTime,
            status: currentShow.status,
            // From the trial store, NOT `currentShow.trials` — the show store
            // never populates that array, so it was always the
            // America/New_York fallback and the offline desk path wrote the
            // wrong fee and registry bucket for a non-Eastern show in the hour
            // before local midnight (MYK9-642 J-F1).
            entryWindowTimezone,
          },
          juniorHandlerDogIds,
          currentStep,
          cart: {
            clearCart,
            // MYK9-3892: reuses the cart the class step opened when it is still held.
            ensureCart: openCartForPay,
            addItem,
            addItems: items => useCartStore.getState().addItems(items),
            abandonCart,
            // Read at checkout time, after the fill, not from this render.
            getCart: () => useCartStore.getState().cart,
            checkoutWithWaitlist: (exhibitorId, ids, lines) =>
              useCartStore.getState().checkoutWithWaitlist(exhibitorId, ids, lines),
            removeItem: itemId => useCartStore.getState().removeItem(itemId),
          },
          submitRegistration,
          isMounted: () => mountedRef.current,
          setIsSubmitting,
          setRegistrationNumber,
          setArmbandAssignments,
          setEntryOutcomes,
          setCreatedEntryOutcomes,
          markStepComplete,
          setCurrentStep,
          updateShowRegistration: (id, updates) => updateShowRegistration(id, updates),
          triggerSync,
          invalidateOwnTodayEntries: () => {
            void invalidateAccountTodayEntries(queryClient, userId);
            // MYK9-2685: a "Join waitlist" filing shows on My Waitlists at once.
            void queryClient.invalidateQueries({ queryKey: ['my-waitlist-entries'] });
          },
          navigate: path => navigate(path),
          showDeskDrawReceipt: filed => {
            state.setDrawFiled(filed);
            markStepComplete(currentStep);
            setCurrentStep(prev => prev + 1);
          },
          releaseLeaveGuard: state.releaseLeaveGuard,
          discardDraftsWithoutFinalSave,
        });
      } finally {
        if (!leavingForStripe) submittingRef.current = false;
      }
      return;
    }

    markStepComplete(currentStep);
    setCurrentStep(prev => prev + 1);
  };

  // Stepping back from Payment keeps the entry agreement tick (owner decision, MYK9-1799):
  // she agreed to the organization's terms, not to a particular list of classes, so making
  // her tick it again after every look at Classes was a repeat step. An emptied entry still
  // unticks it (`useEntryAgreementScope`): what she builds next is a new entry.
  const handleBack = () => {
    if (currentStep > 0) {
      setCurrentStep(prev => prev - 1);
    } else {
      handleExit();
    }
  };

  // Dog selection handler
  const handleDogSelectionChange = async (selectedDogs: string[]) => {
    setRegistrationData(prev => ({ ...prev, selectedDogs }));
    // MYK9-2860: a deselected dog takes its class picks, handlers and deferrals with it.
    const stillSelected = new Set(selectedDogs);
    setClassSelections(prev => pruneClassSelections(prev, stillSelected));
    setHandlerAssignments(prev => pruneHandlerAssignments(prev, stillSelected));
    setHandlerClashDeferred(prev => pruneDeferredPairKeys(prev, stillSelected));
    // MYK9-2862: ...and its rows in the held cart, which /cart would otherwise bill. Only the
    // exhibitor's own entry holds a cart; staff surfaces keep selections locally.
    const exhibitorId = exhibitorProfile?.id;
    if (currentWorkflowMode !== 'exhibitor' || !exhibitorId) return;
    const removedDogIds = new Set(
      registrationData.selectedDogs.filter(id => !stillSelected.has(id))
    );
    if (removedDogIds.size === 0) return;
    // The dog step does not await this, so nothing may escape as a rejection.
    const result = await dropDeselectedDogsFromCart(
      { showId, exhibitorId, removedDogIds },
      {
        currentCart: () => {
          const { cart, isLoading } = useCartStore.getState();
          return { cart, isLoading };
        },
        ensureCart,
        removeDogLines: dogIds => useCartStore.getState().removeDogLines(dogIds),
      }
    ).catch((error: unknown) => {
      logger.error(
        'Removing a deselected dog from the held cart threw',
        'wizardHandlers',
        { showId },
        ensureError(error)
      );
      return { kind: 'failed' as const, dogName: null };
    });
    if (result.kind === 'failed') {
      notifications.error(dropDeselectedDogFailedMessage(result.dogName));
    }
  };

  const draftDogsAvailable = (selectedDogs: string[]) => {
    if (
      selectedDogs.every(id => dogs.some(dog => dog.id === id)) &&
      selectedDogsOwner(dogs, selectedDogs).ok
    ) {
      return true;
    }
    notifications.error(
      'One or more dogs in this draft are unavailable. Your saved entry remains here; you can try again or start a new entry below.'
    );
    return false;
  };

  const handlePendingDraftRegistration = () => {
    const selectedDogs = registrationData.selectedDogs;
    if (!dogsReady || selectedDogs.length === 0) return;
    if (!draftDogsAvailable(selectedDogs)) {
      deactivateDraft();
      setRegistrationData({
        selectedDogs: [],
        entries: [],
        documents: [],
        paymentMethod: defaultPaymentForMode(currentWorkflowMode),
      });
      setClassSelections([]);
      setHandlerAssignments({});
      setHandlerClashDeferred([]);
      setStepCompletionState({});
      setPaymentStatus(PaymentStatus.PENDING);
      setEntryStatus(EntryStatus.PENDING);
      paymentDetailsRef.current = {};
      setStaffChargesJuniorFee(false);
      setReceivedMethod(undefined);
      setAgreedToEntryAgreement(false);
      const dogStep = currentWorkflowConfig.steps.indexOf('dog-selection');
      setCurrentStep(dogStep >= 0 ? dogStep : 0);
      return;
    }
    // The registration follows the resolved owner (useWizardRegistrationOwner).
  };

  // Class selection handler
  const handleClassSelectionChange = (selections: ClassSelectionData[]) => {
    setClassSelections(selections);
  };

  // Handler assignment handler
  const handleHandlerAssignmentChange = (assignments: Record<string, HandlerInfo>) => {
    setHandlerAssignments(assignments);
  };

  // Draft loading handler.
  //
  // `silent` is for the automatic same-tab rehydrate (MYK9-514): the exhibitor
  // reloaded, or came back from a cancelled checkout, and never chose to load
  // anything — a success toast there reports an action they did not take. The
  // failure notices stay in both modes; those explain why the wizard is empty.
  const handleDraftLoaded = (draft: SavedDraft, options?: { silent?: boolean }) => {
    if (draft.data._workflowState?.currentStep === 'confirmation') {
      notifications.error('This entry is already complete. Start a new entry below.');
      return false;
    }
    const selectedDogs = draft.data.selectedDogs ?? [];
    if (dogsReady && selectedDogs.length > 0 && !draftDogsAvailable(selectedDogs)) {
      return false;
    }
    pendingDraftRegistrationRef.current = !dogsReady && selectedDogs.length > 0;
    activateDraft(draft);
    if (draft.data._workflowState) {
      const workflowState = draft.data._workflowState;
      setStepCompletionState(workflowState.stepCompletionState || {});
      setClassSelections(workflowState.classSelections || []);
      setHandlerAssignments(workflowState.handlerAssignments || {});
      setPaymentStatus(workflowState.paymentStatus || PaymentStatus.PENDING);
      setEntryStatus(workflowState.entryStatus || EntryStatus.PENDING);
      // MYK9-879: the declarations return with the selections, or a restored dog
      // would come back at the normal fee and re-submitting would replace the
      // junior-priced cart with undeclared lines.
      setJuniorHandlerDogs(workflowState.juniorHandlerDogIds ?? []);

      // Map steps that may have been removed from the current workflow config
      let targetStep = workflowState.currentStep;
      if (!currentWorkflowConfig.steps.includes(targetStep as StepId)) {
        targetStep = 'class-selection';
      }
      const stepIndex = currentWorkflowConfig.steps.findIndex(s => s === targetStep);
      if (stepIndex >= 0) {
        setCurrentStep(stepIndex);
      }
    }

    setRegistrationData({
      selectedDogs: draft.data.selectedDogs || [],
      entries: draft.data.entries || [],
      documents: draft.data.documents || [],
      paymentMethod: draft.data.paymentMethod,
      specialRequests: draft.data.specialRequests,
    });

    if (!options?.silent) notifications.success('Draft loaded successfully');
    return true;
  };

  // Step indicator click: jump to a completed step or the next step in sequence.
  // Forward is Next by another route, so it waits for the same answers (MYK9-3666). A jump over
  // Classes stops there while a full class still needs the secretary's choice.
  const handleStepClick = (step: number) => {
    if (step > currentStep && !canProceed()) return;
    if (isStepCompleted(step) || step <= Math.max(-1, ...completedSteps) + 1) {
      const classesStep = currentWorkflowConfig.steps.indexOf('class-selection');
      setCurrentStep(fullChoiceUnanswered ? Math.min(step, classesStep) : step);
    }
  };

  const handlePaymentMethodChange = (method: PaymentMethod) => {
    setRegistrationData(prev => ({ ...prev, paymentMethod: method }));
  };

  const handlePaymentMethodClear = () => {
    setRegistrationData(prev => ({ ...prev, paymentMethod: undefined }));
  };

  const handlePaymentDetailsChange = (details: PaymentDetails) => {
    paymentDetailsRef.current = details;
    setStaffChargesJuniorFee(details.chargeJuniorFee === true);
    setReceivedMethod(details.receivedMethod);
  };

  const handlePaymentStatusChange = (regId: string, status: PaymentStatus) => {
    storeUpdatePaymentStatus(regId, status);
  };

  const handleEntryStatusChange = (regId: string, status: EntryStatus, reason?: string) => {
    storeUpdateEntryStatus(regId, status, reason);
  };

  return {
    handleNext,
    handleBack,
    handleDogSelectionChange,
    handlePendingDraftRegistration,
    handleClassSelectionChange,
    handleHandlerAssignmentChange,
    handleDraftLoaded,
    handleExit,
    handleStepClick,
    handlePaymentMethodChange,
    handlePaymentMethodClear,
    handlePaymentDetailsChange,
    handlePaymentStatusChange,
    handleEntryStatusChange,
  };
}
