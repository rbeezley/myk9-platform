/**
 * useRegistrationWizardState — all state, refs, stores, derived values, and the
 * effects that don't depend on the action handlers.
 *
 * This is the data half of the wizard. `createWizardHandlers` (sibling) is the
 * behavior half: it receives this hook's return value and closes over the
 * setters/refs here. `useRegistrationWizard` composes the two. Splitting along
 * the state/behavior seam keeps each file well under the 500-line ceiling
 * without threading a hand-written deps interface — the handlers type against
 * `ReturnType<typeof useRegistrationWizardState>`.
 */

import { flushWritesOnOpen } from './flushWritesOnOpen';
import { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useParams, useNavigate, useMatch, useSearchParams } from 'react-router-dom';
import { useShowRegistrationStore } from '@/store/showRegistrationStore';
import {
  ClassSelectionData,
  RegistrationFormData,
  HandlerInfo,
  PaymentStatus,
  EntryStatus,
  makeHandlerKey,
} from '@/types/show-registration-types';
import type { PaymentMethod, PaymentDetails } from '@/types/show-registration-types';
import {
  readEntryExhibitorId,
  readEntryReturnFormKey,
} from '@/features/registration/entryExhibitorContext';
import { useRegistrationPermissions } from '@/hooks/useRegistrationPermissions';
import { useReplicationSyncActions } from '@/hooks/useReplicationSyncActions';
import { useDogStoreCompat } from '@/hooks/useDogStoreCompat';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { isOwnAddressNeeded } from '@/features/registration/ownAddressNeeded';
import { deriveRegistryId } from '@/features/registries';
import { clubWaiverSigner, useWizardClubWaivers } from '@/features/waivers/useWizardClubWaivers';
import { useRecordAcceptances } from '@/features/entryAgreement/useRecordAcceptances';
import { useAgreementTick } from '@/features/entryAgreement/useAgreementTick';
import { useWizardFollowClub } from '@/features/club-follows/useWizardFollowClub';
import { useShowStore } from '@/store/showStore';
import { useCartStore } from '@/store/cartStore';
import { useClassStoreCompat } from '@/hooks/useClassStoreCompat';
import {
  calculateTotalFees,
  findNoEntryFeeClassIds,
} from '@/components/shows/RegistrationWorkflow/PaymentStep/utils';
import {
  hasPaymentMethodInForce,
  isPaymentMethodSettling,
  useWizardJuniorDeclaration,
  wizardPaymentMode,
} from './useWizardJuniorDeclaration';
import { useDraftPersistence } from '@/hooks/useDraftPersistence';
import type { HandledDraftClass } from '@/hooks/pruneFiledDogsFromDraft';
import { useCreatedInSession } from '@/components/shows/RegistrationWorkflow/CreatedInSessionContext';
import { useAutoTickMarker } from './useAutoTickMarker';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useExhibitorProfile } from '@/hooks/useExhibitorProfile';
import type {
  WorkflowMode,
  StepId,
} from '@/components/shows/RegistrationWorkflow/RegistrationWorkflow.types';
import type { ArmbandAssignment } from '@/components/shows/RegistrationWorkflow/ConfirmationStep.types';
import type { EntrySubmissionOutcome } from '@/services/database/entries';
import {
  WORKFLOW_CONFIGS,
  ALL_STEP_DEFINITIONS,
} from '@/components/shows/RegistrationWorkflow/RegistrationWorkflow.constants';
import {
  selectedDogsOwner,
  type SelectedDogsOwnerResult,
} from '@/features/registration/selectedDogsOwner';
import { useClearFormMoneyOnOwnerChange } from './useClearFormMoneyOnOwnerChange';
import { useDeskFormHeldCents } from '@/components/shows/RegistrationWorkflow/PaymentStep/useDeskFormHeldCents';
import { useDeskPaymentRecordRight } from '@/components/shows/RegistrationWorkflow/PaymentStep/useCanRecordDeskPayment';
import type { DeskFormOutcome } from '@/features/registration/deskFormDue';
import type { StaffCardRequest } from './staffCardHandoff';
import { resolveWizardTitles } from './wizardTitles';
import { usePaymentStepChecks } from './usePaymentStepChecks';
import { useSavesEntryOnDevice } from '@/features/registration/entrySaveTarget';
import type { StaffEntryAttempt } from '@/features/registration/staffEntryAttempt';
import { resolveRegistrationExit } from '../RegistrationWizardPage.routes';
import { deriveAgreementGate, handlerClashIsBlocking, proceedBlockedReason } from './proceedGating';
import { buildDraftFormData } from './buildDraftFormData';
import { autoAssignHandlers } from './autoAssignHandlers';
import { useShowHandlersByDog } from './useShowHandlersByDog';
import { useEntryCloseAvailability } from './useEntryCloseAvailability';
import { useEntryWindowTimezone } from '@/hooks/useEntryWindowTimezone';
import { useClassAvailability } from '@/hooks/useClassAvailability';
import { useOrganizationAgreement } from '@/hooks/queries/useOrganizationAgreement';
import { getRegistrationCapacityState, isStaffWaitlistOnly } from './registrationCapacity';
import { useOwnEntryCrowding } from './useOwnEntryCrowding';
import { crowdedLineNotices } from './ownEntryCrowding';
import { useShowEntryMethod } from '@/features/registration/useShowEntryMethod';
import { useDrawPeriodGate } from '@/features/registration/useDrawPeriodGate';

const EMPTY_CLASS_IDS: ReadonlySet<string> = new Set();
const noop = () => {};

// Exhibitor self-service defaults to online card payment; on-behalf modes
// (secretary/admin/club) can't use card checkout, so they start unset and must
// choose explicitly. Shared by the initial state and the mode-change reset.
export const defaultPaymentForMode = (mode: WorkflowMode): PaymentMethod | undefined =>
  mode === 'exhibitor' ? 'credit_card' : mode === 'secretary_new' ? 'secretary_paid' : undefined;

function allSelectedClassIds(selections: ClassSelectionData[]): Set<string> {
  return new Set(selections.flatMap(s => s.selectedClasses.map(c => c.classId)));
}

export function shouldEnableRegistrationCapacityCheck(workflowMode: WorkflowMode): boolean {
  return workflowMode === 'exhibitor';
}

interface RegistrationCapacityGateInput {
  enabled: boolean;
  isLoading: boolean;
  error: string | null;
  unknownClassCount: number;
}

export function resolveRegistrationCapacityGate({
  enabled,
  isLoading,
  error,
  unknownClassCount,
}: RegistrationCapacityGateInput): {
  capacityReady: boolean;
  capacityUnavailable: boolean;
} {
  if (!enabled) {
    return { capacityReady: true, capacityUnavailable: false };
  }

  return {
    capacityReady: !isLoading && !error && unknownClassCount === 0,
    capacityUnavailable: !isLoading && (!!error || unknownClassCount > 0),
  };
}

export function useRegistrationWizardState() {
  const { showId: showIdParam } = useParams<{ showId: string }>();
  // showId is guaranteed by the outer RegistrationWizardPage guard
  const showId = showIdParam!;
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const isInsideSidebar = !!useMatch('/secretary/*');
  // Pure + pinned by wizardTitles.test.ts; the vocabulary standard
  // (docs/reference/ui-vocabulary.md) rests on these strings and the e2e
  // assertions that also cover them only run against staging.
  const { workflowLabel, sidebarTitle, workflowSubtitle } = resolveWizardTitles({
    isInsideSidebar,
  });
  // Staff only: "Add entry for <exhibitor>" on an entry form names the form to come back to.
  const returnFormKey = isInsideSidebar ? readEntryReturnFormKey(searchParams) : null;
  const returnExhibitorId = isInsideSidebar ? readEntryExhibitorId(searchParams) : null;
  const exitTarget = resolveRegistrationExit(showId, {
    isInsideSidebar,
    returnFormKey,
  });

  // Auth and permissions
  const { isSecretary, isClubAdmin, isSiteAdmin, canAssignArmbands } = useRegistrationPermissions();
  const { user } = useAuthContext();
  const online = useIsOnline();
  const {
    profile: exhibitorProfile,
    isLoading: profileLoading,
    error: profileError,
    refetch: refetchExhibitorProfile,
  } = useExhibitorProfile();
  const syncActions = useReplicationSyncActions();
  const { triggerSync } = syncActions;

  // Open the form with the device's own writes sent, so the cart (which needs server-side records)
  // finds them. A warm device with nothing queued has nothing to send, so it skips the broad pass
  // that used to run on every open (MYK9-3207). Cold, or with a queued write, it syncs as before.
  const hasSynced = useRef(false);
  useEffect(() => {
    if (!hasSynced.current) {
      hasSynced.current = true;
      void flushWritesOnOpen(syncActions);
    }
  }, [syncActions]);

  // INTENT: Re-set mountedRef to true on each mount so React StrictMode's
  // double-invocation of effects in dev (mount → cleanup → mount) doesn't
  // leave the ref permanently false. Without the explicit `= true`, the
  // first cleanup runs and any later async await chain bails out via the
  // `if (!mountedRef.current) return;` guards even though the component
  // is still mounted.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Data stores
  const {
    dogs,
    isLoading: dogsLoading,
    isReady: dogsReady,
    rosterError: dogsError,
    refetch: refetchDogs,
  } = useDogStoreCompat();
  const { shows = [] } = useShowStore();
  const { classes = [] } = useClassStoreCompat();
  const clearCart = useCartStore(state => state.clearCart);
  const ensureCart = useCartStore(state => state.ensureCart);
  const addItem = useCartStore(state => state.addItem);
  const abandonCart = useCartStore(state => state.abandonCart);
  const currentShow = useMemo(() => shows.find(s => s.id === showId), [shows, showId]);
  // MYK9-2656: a held paid-at-desk method is refused at submit when this is false (undefined: unresolved).
  const canRecordDeskPayment = useDeskPaymentRecordRight(currentShow?.clubId);
  // The show store carries no trials (`StoreShow`, MYK9-676); the zone comes
  // from the trial store (MYK9-642 J-F1).
  // `isReady` is the second half (L-F1): mid-hydration the hook still answers,
  // with that same fallback, and this wizard can mount straight onto Payment
  // with a Submit button (see useWizardDraftRehydration). An unresolved zone is
  // its own state, never Eastern.
  const entryWindowTimezoneState = useEntryWindowTimezone(showId);
  const {
    timeZone: entryWindowTimezone,
    isReady: entryWindowTimezoneReady,
    isUnavailable: entryWindowTimezoneUnavailable,
  } = entryWindowTimezoneState;

  // Derived from role flags, not RegistrationContext.mode — that value defaults
  // to 'exhibitor' while RBAC loads, which would hide the secretary search UI.
  const currentWorkflowMode: WorkflowMode = useMemo(() => {
    if (!isInsideSidebar) return 'exhibitor';
    if (isSiteAdmin) return 'site_admin';
    if (isClubAdmin) return 'club_admin';
    if (isSecretary) return 'secretary_new';
    return 'exhibitor';
  }, [isInsideSidebar, isSiteAdmin, isClubAdmin, isSecretary]);

  const currentWorkflowConfig = WORKFLOW_CONFIGS[currentWorkflowMode];
  // MYK9-3666: with no internet a staff entry is saved on this device; nobody picks a mode.
  const savesOnDevice = useSavesEntryOnDevice(currentWorkflowMode !== 'exhibitor');
  const entryAttemptRef = useRef<StaffEntryAttempt | null>(null);

  // Exhibitor review must not present a client-guessed amount as final. Staff
  // flows use their server/offline submission paths directly;
  // the online exhibitor flow shares this availability source with class
  // selection and blocks while it is unresolved.
  const capacityCheckEnabled = shouldEnableRegistrationCapacityCheck(currentWorkflowMode);
  const {
    classes: availabilityClasses,
    isLoading: capacityLoading,
    error: capacityError,
    refetch: refetchClassAvailability,
  } = useClassAvailability(showId, { enabled: capacityCheckEnabled });
  const exposedCapacityError = capacityCheckEnabled ? capacityError : null;

  // Reset step state when workflow mode changes mid-session (e.g. role change)
  // to prevent stale completions from a previous mode allowing skipping payment.
  const prevWorkflowMode = useRef(currentWorkflowMode);
  useEffect(() => {
    if (prevWorkflowMode.current !== currentWorkflowMode) {
      prevWorkflowMode.current = currentWorkflowMode;
      setStepCompletionState({});
      setCurrentStep(0);
      // Re-apply the per-mode payment default. RBAC resolves async, so the mode
      // can start as 'exhibitor' (card default) and flip to an on-behalf mode
      // once permissions load — clear the card default there since on-behalf
      // flows can't use card checkout and would otherwise hit the guard in
      // handleNext. Restore it if the mode flips back to exhibitor.
      setRegistrationData(prev => ({
        ...prev,
        paymentMethod: defaultPaymentForMode(currentWorkflowMode),
      }));
    }
  }, [currentWorkflowMode]);

  // Build steps for HorizontalProgressIndicator
  const steps = useMemo(() => {
    return currentWorkflowConfig.steps.map((stepId, index) => ({
      ...ALL_STEP_DEFINITIONS[stepId],
      id: index,
      completed: false,
    }));
  }, [currentWorkflowConfig.steps]);

  // Wizard state
  const [currentStep, setCurrentStep] = useState(0);
  const [stepCompletionState, setStepCompletionState] = useState<Record<string, boolean>>({});
  const [registrationData, setRegistrationData] = useState<RegistrationFormData>({
    selectedDogs: [],
    entries: [],
    documents: [],
    // INTENT: Default exhibitor self-service to online card payment so most
    // exhibitors can pay instantly without touching the radio; they only switch
    // if they intend to pay by check/cash (and only when the show offers those).
    paymentMethod: defaultPaymentForMode(currentWorkflowMode),
    specialRequests: undefined,
  });

  // Scroll the wizard back to the top on every step change. Steps differ a lot
  // in height, so otherwise the prior scroll offset carries over and a tall step
  // (the payment step in particular) opens scrolled past its first controls —
  // exactly the "I land near the bottom and can't see the payment choices"
  // symptom.
  //
  // TWO calls, because the ref is the shell root and the root is the scroller
  // only when the wizard is full-page:
  //  - `scrollTo` resets the root's OWN offset. This is the full-page case;
  //    `scrollIntoView` alone cannot do it, since bringing an element into view
  //    says nothing about where that element is scrolled internally.
  //  - `scrollIntoView` still handles the embedded /secretary case, where the
  //    sidebar's overflow-auto pane is the ancestor that actually scrolls.
  // Each is a harmless no-op in the other's case.
  const scrollTopRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scrollTopRef.current;
    if (!el) return;
    // jsdom (test env) implements neither; guard so both are no-ops there while
    // still running in every real browser.
    if (typeof el.scrollTo === 'function') el.scrollTo({ top: 0 });
    if (typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'start' });
  }, [currentStep]);

  // Resolve the exhibitor that this submission is filed under. For exhibitor
  // self-service this equals the caller's own people.id (since they only see
  // dogs they own). For mail-in (advancedSearch=true) the secretary may have
  // selected dogs from a different exhibitor — that exhibitor's people.id
  // becomes the enrollment handler.
  const ownerResolution: SelectedDogsOwnerResult = useMemo(
    () => selectedDogsOwner(dogs, registrationData.selectedDogs),
    [dogs, registrationData.selectedDogs]
  );
  // MYK9-2149: the form's-money choice belongs to this exhibitor's form only.
  useClearFormMoneyOnOwnerChange(
    ownerResolution.ok ? ownerResolution.ownerId : undefined,
    registrationData.paymentMethod,
    () => setRegistrationData(prev => ({ ...prev, paymentMethod: undefined }))
  );

  const [classSelections, setClassSelections] = useState<ClassSelectionData[]>([]);
  const [handlerAssignments, setHandlerAssignments] = useState<Record<string, HandlerInfo>>({});
  // MYK9-2021: the dog pairs the exhibitor chose "Decide at the show" for, and
  // how many same-class handler questions the Classes step still has open.
  const [handlerClashDeferred, setHandlerClashDeferred] = useState<string[]>([]);
  const [handlerClashPending, setHandlerClashCount] = useState(0);
  const [handlerClashQuestion, setHandlerClashQuestion] = useState<string | null>(null);
  const setHandlerClashPending = useCallback((count: number, firstQuestion?: string | null) => {
    setHandlerClashCount(count);
    setHandlerClashQuestion(firstQuestion ?? null);
  }, []);
  const [cartOpenFailed, setCartOpenFailed] = useState(false);
  const [classesUnanswered, setFullChoiceUnanswered] = useState(false);
  const [classCopyBusy, setClassCopyBusy] = useState(false);
  const [registrationId, setRegistrationId] = useState<string | undefined>();
  const [registrationNumber, setRegistrationNumber] = useState<string | undefined>();
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>(PaymentStatus.PENDING);
  const [entryStatus, setEntryStatus] = useState<EntryStatus>(EntryStatus.PENDING);
  const [armbandAssignments, setArmbandAssignments] = useState<ArmbandAssignment[]>([]);
  const [entryOutcomes, setEntryOutcomes] = useState<EntrySubmissionOutcome[]>([]);
  const [createdEntryOutcomes, setCreatedEntryOutcomes] = useState<EntrySubmissionOutcome[]>([]);
  const paymentDetailsRef = useRef<PaymentDetails>({});
  // MYK9-2931/2934: the staff "charge junior handler fee" tick, mirrored out of the ref so the
  // entries panel and the card total price it as submit will.
  const [staffChargesJuniorFee, setStaffChargesJuniorFee] = useState(false);
  // MYK9-3798: the cash or check picked, so the summary never says money came in before it was.
  const [receivedMethod, setReceivedMethod] = useState<PaymentDetails['receivedMethod']>();
  // MYK9-2931: the staff card entry just filed, for the receipt's card panel to take payment for.
  const [staffCardRequest, setStaffCardRequest] = useState<StaffCardRequest | null>(null);
  // MYK9-2149: what a form that held money still owes after submit (the receipt says so).
  const [deskFormOutcome, setDeskFormOutcome] = useState<DeskFormOutcome | null>(null);
  // MYK9-3408: the dog and class pairs the desk just filed into a draw; the receipt lists them.
  const [drawFiled, setDrawFiled] = useState<HandledDraftClass[] | null>(null);
  const releaseLeaveGuard = useCreatedInSession()?.markFiled ?? noop;
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const mountedRef = useRef(true);
  const hasAutoSelectedDogs = useRef(false);
  const pendingDraftRegistrationRef = useRef(false);

  const {
    createRegistration,
    submitRegistration,
    currentRegistration,
    setDraftData,
    updateRegistration: updateShowRegistration,
    updatePaymentStatus: storeUpdatePaymentStatus,
    updateEntryStatus: storeUpdateEntryStatus,
  } = useShowRegistrationStore();

  // Draft persistence
  const queryClient = useQueryClient();
  const userId = user?.id || 'anonymous';
  const clampedStep = Math.min(currentStep, currentWorkflowConfig.steps.length - 1);
  const currentStepId: StepId = currentWorkflowConfig.steps[clampedStep];

  useEffect(() => {
    if (!capacityCheckEnabled || currentStepId !== 'payment') return;
    void refetchClassAvailability();
  }, [capacityCheckEnabled, currentStepId, refetchClassAvailability]);

  const { isPassiveAutoTick, markAutoTick } = useAutoTickMarker({
    registrationData,
    currentStepId,
    classSelectionCount: classSelections.length,
    handlerAssignmentCount: Object.keys(handlerAssignments).length,
  });

  const {
    loadDraft: draftLoad,
    activateDraft,
    deactivateDraft,
    deleteDraft: draftDelete,
    availableDrafts,
    discardDraftsWithoutFinalSave,
    hasUnsavedChanges,
  } = useDraftPersistence(showId || '', userId, currentStepId, {
    autoSaveInterval: 30000,
    debug: import.meta.env.DEV,
    // MYK9-3181: only exhibitors have a resume path. A staff on-behalf entry saved here
    // would only resurface as the staff member's own "Continue your entry" prompt.
    suppressSave: isPassiveAutoTick || currentWorkflowMode !== 'exhibitor',
  });

  // Step helpers
  const isStepCompleted = (stepIndex: number) => {
    const stepId = currentWorkflowConfig.steps[stepIndex];
    return stepId ? stepCompletionState[stepId] || false : false;
  };

  const markStepComplete = (stepIndex: number) => {
    const stepId = currentWorkflowConfig.steps[stepIndex];
    if (stepId) {
      setStepCompletionState(prev => ({ ...prev, [stepId]: true }));
    }
  };

  const optimisticState = useMemo(
    () => ({
      formData: registrationData,
      classSelections,
      handlerAssignments,
      paymentStatus,
      entryStatus,
    }),
    [registrationData, classSelections, handlerAssignments, paymentStatus, entryStatus]
  );

  const completedSteps = useMemo(() => {
    return steps
      .map((_step, index) => index)
      .filter(index => {
        const stepId = currentWorkflowConfig.steps[index];
        return stepId ? stepCompletionState[stepId] || false : false;
      });
  }, [steps, currentWorkflowConfig.steps, stepCompletionState]);

  const selectedDogIds = useMemo(
    () => new Set(registrationData.selectedDogs),
    [registrationData.selectedDogs]
  );
  // MYK9-3045: an exhibitor entering a random-draw show asks for places; nothing is paid or
  // waitlisted until the secretary runs the draw. MYK9-3072: the desk keys a mailed entry the
  // same way, as a mailed draw request; the secretary records the check if it is drawn in.
  const entryMethod = useShowEntryMethod(showId);
  const drawEntry = entryMethod === 'random_draw';
  const registrationCapacity = useMemo(
    () =>
      getRegistrationCapacityState(classSelections, availabilityClasses, selectedDogIds, drawEntry),
    [classSelections, availabilityClasses, selectedDogIds, drawEntry]
  );
  // MYK9-3891: lines of this entry that its other lines crowd out, read before Submit.
  const ownEntryCrowding = useOwnEntryCrowding(showId, classSelections, selectedDogIds, {
    enabled: capacityCheckEnabled && !drawEntry,
    onPaymentStep: currentStepId === 'payment',
    refetchClassAvailability,
  });
  const { capacityReady, capacityUnavailable } = resolveRegistrationCapacityGate({
    enabled: capacityCheckEnabled,
    isLoading: capacityLoading || ownEntryCrowding.isLoading,
    error: capacityError ?? ownEntryCrowding.error,
    unknownClassCount: registrationCapacity.unknownClassIds.size,
  });

  // MYK9-1931, "zero is never a price": a selected payable class with no entry fee set
  // (no show fee, no fee of its own) cannot be bought online. Read from the show's RAW
  // fees, since the total below reads a missing pre-entry fee as $0.
  const noEntryFeeClassIds = useMemo(
    () =>
      currentShow && entryWindowTimezoneReady
        ? findNoEntryFeeClassIds(
            registrationData.selectedDogs,
            classSelections,
            classes,
            {
              preEntryFee: currentShow.preEntryFee ?? '',
              dayOfShowFee: currentShow.dayOfShowFee,
              startDate: currentShow.startDate,
              entryCloseDate: currentShow.entryCloseDate,
              earlyDiscountEndsOn: currentShow.earlyDiscountEndsOn,
              entryWindowTimezone,
            },
            capacityReady ? registrationCapacity.waitlistClassIds : new Set()
          )
        : EMPTY_CLASS_IDS,
    [
      currentShow,
      entryWindowTimezoneReady,
      entryWindowTimezone,
      registrationData.selectedDogs,
      classSelections,
      classes,
      capacityReady,
      registrationCapacity.waitlistClassIds,
    ]
  );

  // MYK9-879: the exhibitor's per-dog junior-handler declarations (card checkout
  // only). The effective set feeds the SAME calculation as the panel, the Next
  // gate and the payment step, so the preview equals what checkout charges.
  // ONE payment-method derivation for the whole wizard (the entries panel, the
  // payment step and the declarations all read `paymentResolution`); declarations
  // are offered and priced from the EFFECTIVE method, never the raw selection.
  // MYK9-2149 (inform only): the money the exhibitor's form already holds, read by the server
  // each time the desk's online Payment step opens. It only feeds a banner and the receipt's
  // "still owed" notice; it never changes a payment choice or the submit.
  const formHeldCents = useDeskFormHeldCents({
    enabled: currentWorkflowMode !== 'exhibitor' && !savesOnDevice && currentStepId === 'payment',
    showId,
    handlerId: ownerResolution.ok ? ownerResolution.ownerId : undefined,
  });
  const {
    paymentResolution,
    canDeclareJuniorHandler,
    juniorHandlerDogIds,
    declaredDogIdList,
    setJuniorHandlerDog,
    setJuniorHandlerDogs,
    addJuniorHandlerDogs,
  } = useWizardJuniorDeclaration({
    showId,
    selectedDogs: registrationData.selectedDogs,
    selectedPaymentMethod: registrationData.paymentMethod,
    show: currentShow,
    noEntryFeeSet: noEntryFeeClassIds.size > 0,
    ...wizardPaymentMode(currentWorkflowMode, savesOnDevice),
    staffChargesJuniorFee,
    formHoldsMoney: formHeldCents !== null,
  });
  // Sync draft data
  useEffect(() => {
    setDraftData(
      buildDraftFormData({
        registrationData,
        currentStepId,
        stepCompletionState,
        classSelections,
        handlerAssignments,
        paymentStatus,
        entryStatus,
        juniorHandlerDogIds: declaredDogIdList,
      })
    );
  }, [
    declaredDogIdList,
    registrationData,
    currentStepId,
    stepCompletionState,
    classSelections,
    handlerAssignments,
    paymentStatus,
    entryStatus,
    setDraftData,
  ]);

  // `capacityReady === false` covers two states the user experiences very
  // differently: still loading, and cannot be loaded. (Offline the query pauses
  // rather than failing — see isAvailabilityUnreadable.) Treating "cannot be
  // loaded" as "still checking" tells the exhibitor to wait for something that
  // will never arrive.
  // FOUR states, not three. The question is not only "is there an agreement?"
  // but "have we actually resolved that question for THIS organization?".
  //   resolved with a row  -> must be ticked
  //   resolved with null   -> no agreement configured; nothing to present
  //   not resolved         -> unknown; block
  //
  // Both failure modes here are silent. A paused query (isLoading false,
  // isError false, no data) was once read as "no agreement configured" and let
  // the exhibitor submit without accepting the legal agreement. The hook now
  // runs offline and serves the device copy (MYK9-3137), but with no copy it
  // still errors and this stays blocked. And the client sets a global
  // placeholderData that carries the PREVIOUS organization's agreement across a
  // key change, so `data` can be present and belong to a different show.
  // isSuccess plus !isPlaceholderData is the only combination that means
  // "answered, for this organization".
  const {
    data: entryAgreement,
    isLoading: agreementLoading,
    isFetching: agreementFetching,
    isSuccess: agreementQueryResolved,
    isPlaceholderData: agreementIsPlaceholder,
  } = useOrganizationAgreement(currentShow?.organization ?? '');
  const {
    required: agreementRequired,
    loadingNow: agreementLoadingNow,
    unavailable: agreementUnavailable,
    missing: agreementMissing,
  } = deriveAgreementGate({
    organization: currentShow?.organization,
    hasAgreement: !!entryAgreement,
    isLoading: agreementLoading,
    isFetching: agreementFetching,
    isSuccess: agreementQueryResolved,
    isPlaceholderData: agreementIsPlaceholder,
  });

  // The FULL result, not just the total: the entries panel itemises exactly
  // what this totalled, so the panel, the Next gate and the payment step's
  // amount due all read one calculation (design.md decision 3).
  const liveFeeCalculation = useMemo(
    () =>
      calculateTotalFees(
        registrationData.selectedDogs,
        classSelections,
        dogs,
        classes,
        currentShow && entryWindowTimezoneReady
          ? {
              // Blank stays blank: '0' would read as a $0 pre-entry fee and add the whole day-of fee
              // to a class's own fee, which the server (pre-entry NULL) never charges (MYK9-3098).
              preEntryFee: currentShow.preEntryFee ?? '',
              dayOfShowFee: currentShow.dayOfShowFee,
              juniorHandlerFee: currentShow.juniorHandlerFee,
              startDate: currentShow.startDate,
              earlyDiscountEndsOn: currentShow.earlyDiscountEndsOn,
              // The running total on screen must be the tier the submission
              // will actually charge. Without the close date and the show's
              // timezone this hook applied the OLD start-date-only rule while
              // `submit_show_entries` applied the shared one, so an entry taken
              // after entries closed showed $30 and committed $35 (MYK9-642).
              entryCloseDate: currentShow.entryCloseDate,
              entryWindowTimezone,
            }
          : undefined,
        // MYK9-3045: a draw request owes nothing today, whatever the classes would cost.
        drawEntry
          ? allSelectedClassIds(classSelections)
          : capacityReady
            ? registrationCapacity.waitlistClassIds
            : new Set(),
        juniorHandlerDogIds,
        capacityReady && !drawEntry ? ownEntryCrowding.waitlistLineKeys : undefined
      ),
    [
      drawEntry,
      registrationData.selectedDogs,
      classSelections,
      dogs,
      classes,
      currentShow,
      entryWindowTimezone,
      entryWindowTimezoneReady,
      capacityReady,
      registrationCapacity.waitlistClassIds,
      juniorHandlerDogIds,
      ownEntryCrowding.waitlistLineKeys,
    ]
  );
  const liveTotalFees = liveFeeCalculation.total;

  // MYK9-3091: an exhibitor on a draw show whose draw period has ended is told before choosing classes.
  const entryCloseAvailability = useDrawPeriodGate(
    showId,
    useEntryCloseAvailability({
      showId,
      show: currentShow,
      workflowMode: currentWorkflowMode,
    }),
    drawEntry && currentWorkflowMode === 'exhibitor'
  );

  // Default each entry's handler when the class selections change: the dog's handler on this
  // show, else its owner (MYK9-2695). Waits for the show's handlers (null while read). The mode is
  // 'exhibitor' while RBAC loads, so a default written then (never edited) is upgraded once the
  // staff mode reads them. The derived key fires the effect only when entries change.
  const autoHandlerDefaults = useRef(new WeakSet<HandlerInfo>());
  const autoAssignHandler = currentWorkflowConfig.smartDefaults.autoAssignHandler;
  const showHandlers = useShowHandlersByDog(
    showId,
    autoAssignHandler && currentWorkflowMode !== 'exhibitor'
  );
  const classSelectionsKey = useMemo(
    () =>
      classSelections
        .flatMap(s => s.selectedClasses.map(c => makeHandlerKey(s.dogId, c.classId)))
        .sort()
        .join(','),
    [classSelections]
  );
  useEffect(() => {
    if (classSelections.length === 0 || !autoAssignHandler || showHandlers === null) return;
    setHandlerAssignments(prev =>
      autoAssignHandlers(prev, classSelections, dogs, showHandlers, autoHandlerDefaults.current)
    );
    // classSelectionsKey is derived from classSelections — captures entry changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classSelectionsKey, dogs, autoAssignHandler, showHandlers]);

  // Validation — proceedBlockedReason is the single source of truth; the
  // returned copy renders next to the disabled Next button so the user is
  // never left guessing why the wizard won't advance.
  // MYK9-2860: only dogs still selected count, matching what submit files (a restored draft
  // may still hold picks of a dog that is no longer ticked).
  const selectedDogSet = new Set(registrationData.selectedDogs);
  const selectedDogSelections = classSelections.filter(s => selectedDogSet.has(s.dogId));
  const allEntryKeys = selectedDogSelections.flatMap(s =>
    s.selectedClasses.map(c => makeHandlerKey(s.dogId, c.classId))
  );
  // MYK9-3064: club waivers, asked of an exhibitor's own entry only, for the dogs that have a
  // class in it: a ticked dog with no class is not entered, so it accepts nothing (Codex PR 5286).
  const enteredDogKey = selectedDogSelections
    .filter(s => s.selectedClasses.length > 0)
    .map(s => s.dogId)
    .join(',');
  const enteredDogIds = useMemo(
    () => (enteredDogKey ? Array.from(new Set(enteredDogKey.split(','))) : []),
    [enteredDogKey]
  );
  const clubWaivers = useWizardClubWaivers({
    showId,
    dogIds: enteredDogIds,
    enabled: true,
    // MYK9-3109: a staff entry can be saved on the device, so its ticks can wait too.
    canFileOffline: currentWorkflowMode !== 'exhibitor' && !drawEntry,
    // Staff keying an entry hold the owner's signed paper copy (MYK9-3064 part 3b).
    ...clubWaiverSigner(currentWorkflowMode, dogs, enteredDogIds),
  });
  const {
    agreed: agreedToEntryAgreement,
    acceptance: agreementAcceptance,
    setAgreed: setAgreedToEntryAgreement,
  } = useAgreementTick(showId, entryAgreement?.agreement_text, enteredDogIds);
  const recordAcceptances = useRecordAcceptances({
    showId,
    dogIds: enteredDogIds,
    acceptance: agreementRequired ? agreementAcceptance : undefined,
    staff: currentWorkflowMode !== 'exhibitor',
    canFileOffline: currentWorkflowMode !== 'exhibitor' && !drawEntry,
    recordWaivers: clubWaivers.record,
    userId: user?.id,
  });
  const followClub = useWizardFollowClub({
    clubId: currentShow?.clubId,
    showId,
    enabled: currentWorkflowMode === 'exhibitor',
  });
  const hasSelectedClasses = selectedDogSelections.some(s => s.selectedClasses.length > 0);
  const paymentChecks = usePaymentStepChecks({
    showId,
    workflowMode: currentWorkflowMode,
    onPaymentStep: currentStepId === 'payment',
    drawEntry,
    classSelections,
    selectedDogs: registrationData.selectedDogs,
    paymentMethod: (liveTotalFees > 0 && paymentResolution.effectivePaymentMethod) || undefined,
    savesOnDevice,
    entryAttempt: entryAttemptRef,
    triggerSync,
  });
  const fullChoiceUnanswered =
    currentStepId === 'payment' ? paymentChecks.fullChoiceUnanswered : classesUnanswered;
  // MYK9-3676: asked in a popup after Next on the Dogs step. Offline the save
  // cannot run, so it is not asked there.
  const ownAddressNeeded =
    online &&
    isOwnAddressNeeded({
      workflowMode: currentWorkflowMode,
      registryId: currentShow ? deriveRegistryId(currentShow.organization) : null,
      profile: exhibitorProfile,
      dogs,
      selectedDogs: registrationData.selectedDogs,
    });
  const proceedBlocked = proceedBlockedReason({
    stepId: currentStepId,
    selectedDogsCount: registrationData.selectedDogs.length,
    ownerSelectionOk: ownerResolution.ok,
    hasSelectedClasses,
    entryCount: allEntryKeys.length,
    unansweredHandlerClashCount: handlerClashPending,
    handlerClashQuestion,
    cartOpenFailed,
    fullChoiceUnanswered,
    checkingClasses: paymentChecks.checkingClasses,
    needsServerReason: paymentChecks.needsServerReason,
    classCopyBusy,
    unassignedHandlerCount: allEntryKeys.filter(key => !handlerAssignments[key]?.handlerName)
      .length,
    totalFees: liveTotalFees,
    hasPaymentMethod: hasPaymentMethodInForce(registrationData.paymentMethod, paymentResolution),
    paymentMethodSettling: isPaymentMethodSettling(
      registrationData.paymentMethod,
      paymentResolution
    ),
    needsAgreement: agreementRequired,
    agreementUnavailable,
    agreementMissing,
    agreementLoadingNow,
    agreedToEntryAgreement,
    agreementOnBehalf: currentWorkflowMode !== 'exhibitor',
    capacityReady,
    entryWindowTimezoneReady,
    entryWindowTimezoneUnavailable,
    blockedClassCount: registrationCapacity.blockedClassIds.size + ownEntryCrowding.blockedCount,
    capacityUnavailable,
    waiversBlockedReason: clubWaivers.blockedReason,
  });
  const handlerClashBlocking = handlerClashIsBlocking({
    stepId: currentStepId,
    hasSelectedClasses,
    cartOpenFailed,
    classCopyBusy,
    unansweredHandlerClashCount: handlerClashPending,
  });
  const canProceed = () => proceedBlocked === null;
  const isLastStep = currentStep === steps.length - 1;

  return {
    // Routing / chrome
    showId,
    navigate,
    isInsideSidebar,
    savesOnDevice,
    entryAttemptRef,
    returnFormKey,
    returnExhibitorId,
    exitTarget,
    workflowLabel,
    sidebarTitle,
    workflowSubtitle,
    scrollTopRef,

    // Identity / permissions
    userId,
    queryClient,
    canAssignArmbands,
    canRecordDeskPayment,
    exhibitorProfile,
    triggerSync,

    // Stores / data
    dogs,
    clubWaivers,
    recordAcceptances,
    followClub,
    dogsLoading,
    dogsReady,
    dogsError: dogsReady ? null : dogsError || (!exhibitorProfile ? profileError : null),
    resumeDataLoading: profileLoading || dogsLoading,
    // Unresolved identity is its own state: no roster request is in flight and
    // an empty roster says nothing about this exhibitor. A profile error is a
    // failure the exhibitor can retry, so it is not identity-pending.
    dogsIdentityPending: !exhibitorProfile?.person_id && !profileError,
    retryDogLoad: () => {
      // Never refetch the roster without a resolved person — the query is
      // disabled for that reason and refetch() would bypass it.
      if (exhibitorProfile?.person_id && !profileError) refetchDogs();
      else void refetchExhibitorProfile();
    },
    classes,
    currentShow,
    clearCart,
    ensureCart,
    addItem,
    abandonCart,
    createRegistration,
    submitRegistration,
    currentRegistration,
    updateShowRegistration,
    storeUpdatePaymentStatus,
    storeUpdateEntryStatus,

    // Workflow config
    currentWorkflowMode,
    currentWorkflowConfig,
    steps,

    // Wizard state + setters
    currentStep,
    setCurrentStep,
    setStepCompletionState,
    registrationData,
    setRegistrationData,
    isPassiveAutoTick,
    markAutoTick,
    classSelections,
    setClassSelections,
    handlerAssignments,
    setHandlerAssignments,
    handlerClashDeferred,
    setHandlerClashDeferred,
    handlerClashBlocking,
    setHandlerClashPending,
    setCartOpenFailed,
    fullChoiceUnanswered,
    setFullChoiceUnanswered,
    setClassCopyBusy,
    registrationId,
    setRegistrationId,
    registrationNumber,
    setRegistrationNumber,
    paymentStatus,
    setPaymentStatus,
    setEntryStatus,
    armbandAssignments,
    setArmbandAssignments,
    entryOutcomes,
    setEntryOutcomes,
    createdEntryOutcomes,
    setCreatedEntryOutcomes,
    paymentDetailsRef,
    setStaffChargesJuniorFee,
    receivedMethod,
    setReceivedMethod,
    staffCardRequest,
    setStaffCardRequest,
    drawFiled,
    setDrawFiled,
    releaseLeaveGuard,
    isSubmitting,
    setIsSubmitting,
    agreedToEntryAgreement,
    setAgreedToEntryAgreement,
    submittingRef,
    mountedRef,
    hasAutoSelectedDogs,
    pendingDraftRegistrationRef,

    // Drafts
    draftLoad,
    activateDraft,
    deactivateDraft,
    draftDelete,
    availableDrafts,
    discardDraftsWithoutFinalSave,
    hasUnsavedChanges,

    // Derived
    currentStepId,
    optimisticState,
    completedSteps,
    liveTotalFees,
    liveFeeCalculation,
    formHeldCents,
    deskFormOutcome,
    setDeskFormOutcome,
    noEntryFeeClassIds,
    paymentResolution,
    canDeclareJuniorHandler,
    juniorHandlerDogIds,
    setJuniorHandlerDog,
    setJuniorHandlerDogs,
    addJuniorHandlerDogs,
    capacityReady,
    capacityError: exposedCapacityError,
    capacityUnavailable,
    refetchClassAvailability: ownEntryCrowding.refetchAll,
    waitlistClassIds: registrationCapacity.waitlistClassIds,
    blockedClassIds: registrationCapacity.blockedClassIds,
    ownEntryCrowdingNotices: capacityReady
      ? crowdedLineNotices(ownEntryCrowding.lines, dogs, classes)
      : [],
    // MYK9-2673: an exhibitor's classes are all full; MYK9-3666: staff chose the waitlist for all.
    waitlistOnly:
      currentWorkflowMode === 'exhibitor'
        ? capacityReady && registrationCapacity.waitlistOnly
        : isStaffWaitlistOnly(currentWorkflowMode, selectedDogSelections),
    drawEntry,
    entryCloseAvailability,
    entryWindowTimezone,
    entryWindowTimezoneReady,
    entryWindowTimezoneUnavailable,
    entryWindowTimezoneState,
    ownerResolution,
    proceedBlocked,
    ownAddressNeeded,
    canProceed,
    isLastStep,
    isStepCompleted,
    markStepComplete,
  };
}

export type RegistrationWizardState = ReturnType<typeof useRegistrationWizardState>;
