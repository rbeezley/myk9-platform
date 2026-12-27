import { EntryLevelAdvice, getEntryAdviceKind } from './ClassSelectionStep.entryAdvice';
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Info } from 'lucide-react';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { Link } from 'react-router-dom';
import { useDogStoreCompat } from '@/hooks/useDogStoreCompat';
import { useRefreshOnReturn } from '@/hooks/useRefreshOnReturn';
import { useShowStore } from '@/store/showStore';
import { useTrialStore } from '@/store/trialStore';
import { useEntryWindowTimezone } from '@/hooks/useEntryWindowTimezone';
import { useClassStoreCompat } from '@/hooks/useClassStoreCompat';
import { useExistingEntries } from '@/hooks/useExistingEntries';
import { useCartStore, useCartItems } from '@/store/cartStore';
import type { EnsureCartResult } from '@/store/cartStore.types';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useExhibitorProfile } from '@/hooks/useExhibitorProfile';
import { useClassAvailability } from '@/hooks/useClassAvailability';
import { useStaffCapacity } from '@/hooks/queries/useStaffCapacity';
import { useReplicationSync } from '@/hooks/useReplicationSync';
import { toast } from 'sonner';
import { HandlerClashSection } from './HandlerClashSection';
import { DogHandlerSection } from './DogHandlerSection';
import type { ClassSelectionStepProps } from './ClassSelectionStep.types';
import {
  getDogById,
  levelFee,
  getCartCountForDog,
  reconcileCartToSelections,
  toggleClassSelection,
} from './ClassSelectionStep.helpers';
import {
  DogTabTrigger,
  TrialSection,
  NoTrialsAlert,
  NoClassesAlert,
  AvailabilityUnreadableNotice,
  ElementCard,
} from './ClassSelectionStep.components';
import { AlreadyEnteredNotice } from './AlreadyEnteredNotice';
import { ClassStepHeading, DogSwitcher } from './ClassSelectionStep.dogSwitcher';
import { NoRegistrationNumberHelp } from '@/components/dogs/NoRegistrationNumberHelp';
import { resolveConfiguredRegistryId } from '@/features/registries';
import { Skeleton } from '@/components/common/SkeletonLoaders';
import AddRegistrationPanel from '@/components/dogs/DogDetails/Registrations/AddRegistrationPanel';
import { useInlineDogRegistration } from './useInlineDogRegistration';
import { OWN_ADDRESS_HREF, OwnerAddressAction } from './OwnerAddressFix';
import { dogReadinessChipText, getDogReadinessItems } from './dogReadiness';
import { OwnerAddressFillDialog, type OwnerAddressFillTarget } from './OwnerAddressFillDialog';
import '@/styles/myk9-registration-workflow.css';
import { buildAvailabilityMap, isAvailabilityUnreadable } from './ClassSelectionStep.availability';
import {
  eitherLooksFull,
  hasUnansweredFullChoice,
  setFullClassChoice,
  classesForStaff,
  useDeviceAvailability,
  withDefaultFullChoice,
  withThisEntryCounted,
  type AvailabilityLookup,
} from './ClassSelectionStep.fullChoice';
import { useHasUnsentDog, useSavesEntryOnDevice } from '@/features/registration/entrySaveTarget';
import { useCartToggleGate } from './ClassSelectionStep.cartReady';
import { WaitlistFreeNote } from '../waitlistFreeCopy';
import { canManageShowSurface } from '@/utils/roleScopes';
import { ClosedClassRemovedNotice } from '@/components/cart/ClosedClassRemovedNotice';
import { formatWeekdayLongMonthDay } from '@/lib/format/dates';
import { ClassCopyControls } from './ClassCopyControls';
import { useClassCopy } from './useClassCopy';
import { applyAllLabel, applyAllScope, sourceClasses } from './ClassSelectionStep.copyPlan';
import { enrichElementGroups, type EnrichContext } from './ClassSelectionStep.enrich';
import { buildClassesByTrialElement } from './ClassSelectionStep.groups';
import { useShowClassJudges } from './useShowClassJudges';
import { JudgeNamesNotice } from './JudgeNamesNotice';
import { copiedJudgeNotes, hasUnreadJudge, placeTrialJudges } from './ClassSelectionStep.judges';

export type { ClassSelectionStepProps } from './ClassSelectionStep.types';

export const ClassSelectionStep: React.FC<ClassSelectionStepProps> = ({
  selectedDogs,
  classSelections,
  onSelectionChange,
  showId,
  drawEntry = false,
  handlerAssignments,
  onHandlerAssignmentChange,
  handlerClash,
  onCartOpenFailedChange,
  onFullChoiceUnansweredChange,
  onClassCopyBusyChange,
  workflowMode,
  ownerAddressWarnOnly = false,
}) => {
  const { dogs, refetch } = useDogStoreCompat();
  const { shows = [] } = useShowStore();
  const trials = useTrialStore(s => s.trials);
  const trialClasses = useTrialStore(s => s.trialClasses);
  const { classes: queryClasses = [] } = useClassStoreCompat();
  const { isSecretary, isAdmin, hasRole, userWithRoles } = useAuthContext();
  const { profile: exhibitorProfile, refetch: refetchExhibitorProfile } = useExhibitorProfile();
  const { status: syncStatus } = useReplicationSync();
  // 'idle' means sync hasn't started yet (status initialises to idle before
  // the first triggerSync() fires). Treat idle + syncing as loading so we
  // don't flash "no trials" before the first download completes.
  const isTrialsSyncing =
    syncStatus.isSyncing ||
    syncStatus.tablesStatus.trials === 'syncing' ||
    syncStatus.tablesStatus.trials === 'idle';

  const [activeTab, setActiveTab] = useState(selectedDogs[0] || '');
  // MYK9-3296: the row and the total show an add; this says it to screen readers.
  const [announcement, setAnnouncement] = useState('');
  const dogTabsRef = useRef<HTMLDivElement>(null);
  /**
   * Key of the cart add currently in flight, or null.
   *
   * A ref, not `useState`. This was `const [, setIsAddingToCart] = useState(...)`
   * -- the value was discarded, so nothing could read it and the in-flight guard
   * did not exist; a fast double-click on an unselected chip fired two inserts
   * and the second died on the unique index (MYK9-530). A ref is also the
   * correct shape even had the value been kept: two clicks in the same React
   * batch read the same stale state, while a ref is written synchronously.
   * Nothing renders from it, so no state is needed.
   */
  const addingItemRef = useRef<string | null>(null);
  const {
    registrationDogId,
    openRegistrationEditor,
    closeRegistrationEditor,
    saveRegistrationForm,
  } = useInlineDogRegistration(refetch);
  // MYK9-3009: the registry of the trial that opened the panel (it is shared across trials).
  const [registrationRegistryId, setRegistrationRegistryId] = useState<string | null>(null);
  // MYK9-1010: the dog whose owner's missing address parts staff are filling.
  const [addressTarget, setAddressTarget] = useState<OwnerAddressFillTarget | null>(null);
  const isOwnAddress = (workflowMode ?? 'exhibitor') === 'exhibitor';
  // MYK9-1973: "Add your address" opens the profile in a new tab; coming back
  // re-reads the owner and the dogs (whose rows carry the owner) so the blocked
  // class card clears without a reload.
  useRefreshOnReturn(async () => {
    refetch();
    await refetchExhibitorProfile();
  }, isOwnAddress);

  const storeCartItems = useCartItems();
  const cartShowId = useCartStore(state => state.cart?.show_id ?? null);
  const cartExhibitorId = useCartStore(state => state.cart?.exhibitor_id ?? null);
  const cartIsLoading = useCartStore(state => state.isLoading);
  const ensureCart = useCartStore(state => state.ensureCart);
  const addItem = useCartStore(state => state.addItem);
  const removeItem = useCartStore(state => state.removeItem);

  const { existingEntries, getExistingEntry, getEntriesForDog, getReEntryBlockReason } =
    useExistingEntries(showId);
  const { classes: availabilityClasses, isLoading: availabilityLoading } =
    useClassAvailability(showId);

  const show = shows.find(s => s.id === showId);
  const { timeZone: entryWindowTimezone, isReady: entryWindowTimezoneReady } =
    useEntryWindowTimezone(showId);

  /**
   * Show officials take late entries at the desk for a class already in the
   * ring, so the started-class guard (MYK9-516) does not apply to them.
   *
   * SCOPED to the show's owning club, not `isSecretary || isAdmin`. The server's
   * `v_is_official` is `is_site_admin() OR is_show_secretary(show) OR
   * is_club_admin(club)` — all club-scoped but the first — so a global role
   * boolean would hand Club A's secretary an enabled chip on Club B's show and
   * the RPC would then refuse the entry with a 403. That is the exact shape of
   * MYK9-123 / MYK9-458, and `scopedManageGate.test.ts` exists to catch it.
   *
   * `canManageShowSurface` denies while `clubId` is unknown, which is the right
   * direction here: a secretary briefly sees the chip disabled and explained,
   * rather than an exhibitor briefly seeing it enabled.
   */
  const isStaff = canManageShowSurface({
    isSecretary,
    isAdmin,
    hasRole,
    userWithRoles,
    clubId: show?.clubId,
    shows,
  });
  const showTrials = useMemo(
    () =>
      (trials || [])
        .filter(t => t.showId === showId)
        .sort((a, b) => {
          const orderA = a.order ? parseInt(a.order, 10) : Infinity;
          const orderB = b.order ? parseInt(b.order, 10) : Infinity;
          if (orderA !== orderB) return orderA - orderB;
          return (a.trialDate || '').localeCompare(b.trialDate || '');
        }),
    [trials, showId]
  );

  const [expandedTrials, setExpandedTrials] = useState<Set<string>>(
    () => new Set(showTrials.map(t => t.id))
  );

  const toggleTrial = useCallback((trialId: string) => {
    setExpandedTrials(prev => {
      const next = new Set(prev);
      if (next.has(trialId)) {
        next.delete(trialId);
      } else {
        next.add(trialId);
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (showTrials.length === 0) return;
    setExpandedTrials(prev => {
      if (prev.size > 0) return prev; // already has expansions, don't override
      return new Set(showTrials.map(t => t.id));
    });
    // only on length change, not full deep compare
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showTrials.length]);

  const classesByTrialElement = useMemo(
    () =>
      buildClassesByTrialElement({
        showTrials,
        trialClasses,
        queryClasses,
        availabilityClasses,
        show,
        entryWindowTimezone,
        entryWindowTimezoneReady,
        isStaff,
      }),
    [
      showTrials,
      trialClasses,
      queryClasses,
      availabilityClasses,
      show,
      entryWindowTimezone,
      entryWindowTimezoneReady,
      isStaff,
    ]
  );
  const showClassIds = useMemo(
    () =>
      [...classesByTrialElement.values()].flatMap(groups =>
        groups.flatMap(group => group.levels.map(level => level.classId))
      ),
    [classesByTrialElement]
  );
  const judges = useShowClassJudges(
    showId,
    showTrials.map(trial => trial.id)
  );
  const judgesByTrial = useMemo(
    () => placeTrialJudges(classesByTrialElement, judges.judgeOf),
    [classesByTrialElement, judges.judgeOf]
  );
  const readinessByDog = useMemo(() => {
    const byDog = new Map<string, ReturnType<typeof getDogReadinessItems>>();
    for (const dogId of selectedDogs) {
      byDog.set(
        dogId,
        getDogReadinessItems({
          dog: getDogById(dogs, dogId),
          trials: showTrials.map(trial => ({
            registryId: trial.registryId,
            trialType: trial.trialType,
            classes: (classesByTrialElement.get(trial.id) ?? []).flatMap(group =>
              group.levels.map(l => ({
                className: l.className,
                element: group.element,
                level: l.level,
              }))
            ),
          })),
          isOwnAddress,
          ownerAddressWarnOnly,
          managerExemption: isStaff,
        })
      );
    }
    return byDog;
  }, [
    selectedDogs,
    dogs,
    showTrials,
    classesByTrialElement,
    isOwnAddress,
    ownerAddressWarnOnly,
    isStaff,
  ]);

  const hasClassGroups = useMemo(
    () => Array.from(classesByTrialElement.values()).some(groups => groups.length > 0),
    [classesByTrialElement]
  );

  const entryAdviceKind = useMemo(
    () => getEntryAdviceKind(classesByTrialElement.values()),
    [classesByTrialElement]
  );

  const exhibitorId = exhibitorProfile?.id;
  // The cart requires classes to exist in Supabase (FK on entry_cart_items.class_id), but
  // wizard-created classes may only be in the replication layer. Local selection state is
  // sufficient — the cart is only needed for exhibitor self-service persistence.
  //
  // MYK9-2998: the staff entry wizard never uses a personal cart. Role flags alone missed a
  // club admin who also has an exhibitor profile, so another exhibitor's dog went into THEIR
  // cart. `workflowMode` is derived from the same role flags plus club admin.
  const isStaffWorkflow = (workflowMode ?? 'exhibitor') !== 'exhibitor';
  const useCartFlow = !!exhibitorId && !isSecretary && !isAdmin && !isStaffWorkflow && !drawEntry;
  // Staff entries ignore any personal cart the signed-in user holds: a leftover item there
  // would show a chip checked that the local-selection toggle can never uncheck.
  const cartItems = useMemo(
    () => (useCartFlow ? storeCartItems : storeCartItems.slice(0, 0)),
    [useCartFlow, storeCartItems]
  );
  const [cartOpenAttempt, setCartOpenAttempt] = useState(0);
  // What the opener said, which is the ONLY thing this step renders its cart
  // state from — the alert AND the chips. `null` means "not asked yet / in
  // flight"; everything else is a `ready` cart or a `failed` message, and the
  // opener is bounded in time, so "in flight" cannot be permanent (MYK9-581).
  const [cartOpen, setCartOpen] = useState<EnsureCartResult | null>(null);
  const [cartReopening, setCartReopening] = useState(false);
  const openedKeyRef = useRef<string | null>(null);
  useEffect(() => {
    // One call, not load-then-create: the two-step opener raced itself and the
    // loser's INSERT died on the active-cart unique index (MYK9-581).
    // `ensureCart` also RECOVERS a cart whose hold has lapsed, with its items,
    // rather than replacing it with an empty one.
    //
    // No `.catch`: `ensureCart` resolves `{ kind: 'failed' }` instead of
    // rejecting, pinned by `cartStore.ensureCart.test.ts`.
    if (!exhibitorId || !showId || !useCartFlow) return;
    const key = `${showId}:${exhibitorId}`;
    let cancelled = false;
    if (openedKeyRef.current === key) {
      // A retry of the SAME cart: keep the alert and the button on screen and
      // say the retry is running, rather than blanking both back to the silent
      // state the exhibitor just clicked to escape (review D4).
      setCartReopening(true);
    } else {
      openedKeyRef.current = key;
      setCartOpen(null);
    }
    void ensureCart(showId, exhibitorId).then(result => {
      if (cancelled) return;
      setCartOpen(result);
      setCartReopening(false);
    });
    return () => {
      cancelled = true;
    };
  }, [showId, exhibitorId, useCartFlow, ensureCart, cartOpenAttempt]);

  // MYK9-3666: with no internet, fullness is counted from this device's own entries.
  const savesOnDevice = useSavesEntryOnDevice(isStaffWorkflow);
  // The save asks the same: a dog still being sent keeps the entry on this device too.
  const dogUnsent = useHasUnsentDog(selectedDogs, isStaffWorkflow && !savesOnDevice);
  const deviceAvailability = useDeviceAvailability(
    showId,
    showClassIds,
    classSelections,
    selectedDogs,
    (savesOnDevice || dogUnsent) && !drawEntry
  );
  // Staff are held to other spots than an online entry is, so theirs are counted on their own.
  const countsForStaff = isStaffWorkflow && !drawEntry;
  const staffCapacity = useStaffCapacity(showId, countsForStaff);
  const countedClasses = useMemo(
    () =>
      countsForStaff
        ? classesForStaff(availabilityClasses, staffCapacity.limits)
        : availabilityClasses,
    [countsForStaff, availabilityClasses, staffCapacity.limits]
  );
  const availabilityMap = useMemo(
    () =>
      buildAvailabilityMap(
        countedClasses.map(cls => ({
          ...cls,
          isFull: cls.isFull && !drawEntry,
          // An older answer still says what was full, but nobody can join a waitlist offline.
          allowsWaitlist: savesOnDevice ? false : cls.allowsWaitlist,
          countedOnDevice: savesOnDevice,
        }))
      ),
    [savesOnDevice, countedClasses, drawEntry]
  );
  const serverAvailability = useMemo<AvailabilityLookup>(
    () =>
      staffCapacity.limits && countsForStaff
        ? withThisEntryCounted(availabilityMap, staffCapacity.limits, classSelections, selectedDogs)
        : (_dogId, classId) => availabilityMap.get(classId),
    [countsForStaff, staffCapacity.limits, availabilityMap, classSelections, selectedDogs]
  );
  const availabilityOf = !deviceAvailability
    ? serverAvailability
    : savesOnDevice
      ? deviceAvailability
      : eitherLooksFull(serverAvailability, deviceAvailability);

  const availabilityUnreadable = isAvailabilityUnreadable({
    isLoading: availabilityLoading || staffCapacity.isLoading,
    rowCount: deviceAvailability && savesOnDevice ? showClassIds.length : availabilityMap.size,
  });

  const fullChoiceUnanswered =
    isStaffWorkflow &&
    !drawEntry &&
    hasUnansweredFullChoice(classSelections, selectedDogs, availabilityOf);
  // Not cleared on leaving: the question stands until this step is shown again and it is answered.
  useEffect(() => {
    onFullChoiceUnansweredChange?.(fullChoiceUnanswered);
  }, [fullChoiceUnanswered, onFullChoiceUnansweredChange]);

  // MYK9-2985: only the exhibitor flow renders the Try again alert, so only it may
  // tell the wizard to point at it; staff get no dead-end footer.
  const cartOpenFailed = useCartFlow && cartOpen?.kind === 'failed';
  useEffect(() => {
    onCartOpenFailedChange?.(cartOpenFailed);
    return () => onCartOpenFailedChange?.(false);
  }, [cartOpenFailed, onCartOpenFailedChange]);

  // When returning to the form in a new session, the Supabase cart loads with
  // persisted items but classSelections (wizard-level state) starts empty.
  // isClassSelected() shows them as checked (inCart), but canProceed() only
  // reads classSelections — so Next stays grayed out. Reconcile once on load.
  // The global cart may still hold a previous show's items while this show's cart loads.
  // Reconciling against stale items would copy the wrong show's classes and
  // set the ref, preventing a second reconcile once the right cart arrives.
  // One predicate for "the held cart is this show's and this exhibitor's, and
  // has settled": the reconcile reads it, `handleClassToggle` writes through
  // it, and the chips render disabled while it is false (MYK9-542).
  const { cartReady, blockedReason, onBlockedByCart } = useCartToggleGate({
    useCartFlow,
    cartOpen,
    cartIsLoading,
    cartShowId,
    cartExhibitorId,
    showId,
    exhibitorId,
  });

  const hasReconciledFromCart = useRef(false);
  useEffect(() => {
    if (hasReconciledFromCart.current) return;
    if (!useCartFlow) return;
    if (!cartReady) return;
    if (cartItems.length === 0) return;
    const reconstructed = reconcileCartToSelections(
      cartItems,
      classSelections,
      new Set(selectedDogs)
    );
    if (!reconstructed) return;
    hasReconciledFromCart.current = true;
    onSelectionChange(reconstructed);
  }, [cartItems, classSelections, selectedDogs, useCartFlow, cartReady, onSelectionChange]);

  const handleClassToggle = async (
    dogId: string,
    trialId: string,
    classId: string,
    entryFee: number
  ) => {
    // Cleared first so the same sentence is announced again for the next class.
    setAnnouncement('');
    await toggleClassSelection({
      useCartFlow,
      cartItems,
      classSelections,
      dogId,
      trialId,
      classId,
      entryFee,
      onSelectionChange: next =>
        onSelectionChange(
          isStaffWorkflow
            ? withDefaultFullChoice(next, dogId, classId, availabilityOf(dogId, classId))
            : next
        ),
      addItem,
      removeItem,
      setAddingItem: (itemKey: string | null) => {
        addingItemRef.current = itemKey;
      },
      isAddInFlight: () => addingItemRef.current !== null,
      isCartReady: cartReady,
      onBlockedByCart,
      notifyAdded: () => setAnnouncement('Added to your entry'),
      notifyError: message => toast.error(message),
    });
  };

  const getEnrichContext = (): EnrichContext => ({
    availabilityOf,
    availabilityClasses: countedClasses,
    availabilityLoading: availabilityLoading || staffCapacity.isLoading,
    cartItems,
    classSelections,
    isStaff,
    isOwnAddress,
    ownerAddressWarnOnly,
    secretaryContact: show?.clubEmail,
    getExistingEntry,
    getReEntryBlockReason,
  });
  // Trials that list classes; "Apply to all" and "Same as previous" walk these in order.
  const copyableTrialIds = showTrials
    .filter(trial => (classesByTrialElement.get(trial.id) ?? []).length > 0)
    .map(trial => trial.id);
  const copyTrialLabel = (trialId: string) => {
    const trial = showTrials.find(t => t.id === trialId);
    return [trial?.name || 'Unnamed Trial', formatWeekdayLongMonthDay(trial?.trialDate)]
      .filter(Boolean)
      .join(' · ');
  };
  const copy = useClassCopy({
    showTrials,
    groupsByTrial: classesByTrialElement,
    dogs,
    getContext: getEnrichContext,
    useCartFlow,
    isCartReady: cartReady,
    onBlockedByCart,
    classSelections,
    onSelectionChange,
    addItem,
    removeItem,
    addingItemRef,
    expandTrials: ids => setExpandedTrials(prev => new Set([...prev, ...ids])),
  });

  const copyBusy = copy.busy;
  useEffect(() => {
    onClassCopyBusyChange?.(copyBusy);
    return () => onClassCopyBusyChange?.(false);
  }, [copyBusy, onClassCopyBusyChange]);

  if (selectedDogs.length === 0) {
    return (
      <Alert>
        <Info className="h-4 w-4" />
        <AlertDescription>Please select at least one dog in the previous step.</AlertDescription>
      </Alert>
    );
  }

  const multipleDogs = selectedDogs.length > 1;
  const shownDogId = selectedDogs.includes(activeTab) ? activeTab : selectedDogs[0]!;
  const shownDog = getDogById(dogs, shownDogId);
  const shownDogName = shownDog?.callName || shownDog?.name || 'this dog';
  const switchDog = () => {
    dogTabsRef.current?.scrollIntoView({ block: 'nearest' });
    dogTabsRef.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
  };

  return (
    <div className="space-y-3">
      <Tabs value={shownDogId} onValueChange={setActiveTab} className="space-y-3">
        {multipleDogs && (
          <DogSwitcher ref={dogTabsRef}>
            {selectedDogs.map(dogId => (
              <DogTabTrigger
                key={dogId}
                dogId={dogId}
                dog={getDogById(dogs, dogId)}
                isActive={shownDogId === dogId}
                existingEntryCount={getEntriesForDog(dogId).length}
                cartCount={Math.max(
                  getCartCountForDog(cartItems, dogId),
                  classSelections.find(sel => sel.dogId === dogId)?.selectedClasses.length ?? 0
                )}
                readinessText={dogReadinessChipText(readinessByDog.get(dogId) ?? [])}
                readinessDetail={(readinessByDog.get(dogId) ?? []).map(i => i.label).join(', ')}
              />
            ))}
          </DogSwitcher>
        )}

        <ClassStepHeading dogName={shownDogName} onSwitchDog={multipleDogs ? switchDog : null} />
        <p role="status" className="sr-only">
          {announcement}
        </p>

        {useCartFlow && <ClosedClassRemovedNotice />}

        {useCartFlow && cartOpen?.kind === 'failed' && (
          // Rendered from the opener's own result, not from a separate error flag
          // that some failure path might forget to set: without this the chips
          // simply stayed disabled behind "Loading your cart…" and nothing ever
          // said why (rounds 2 and 3).
          <Alert variant="destructive">
            <Info className="h-4 w-4" />
            <AlertDescription className="flex flex-wrap items-center gap-3">
              <span>We couldn’t open your entry, so classes can’t be selected yet.</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={cartReopening}
                onClick={() => setCartOpenAttempt(attempt => attempt + 1)}
              >
                {cartReopening ? 'Retrying…' : 'Try again'}
              </Button>
            </AlertDescription>
          </Alert>
        )}

        {/* Advice for an exhibitor choosing their own classes, not for a secretary
          keying in a form that already names them (MYK9-2020). */}
        {isOwnAddress && <EntryLevelAdvice kind={entryAdviceKind} showId={showId} />}

        {!drawEntry &&
          [...availabilityMap.values()].some(cls => cls.isFull && cls.allowsWaitlist !== false) && (
            <WaitlistFreeNote />
          )}

        <JudgeNamesNotice
          unavailable={judges.settled && hasUnreadJudge(classesByTrialElement, judges.judgeOf)}
          retrying={judges.retrying}
          onRetry={judges.retry}
        />

        {selectedDogs.map(dogId => {
          const existingEntryCount = getEntriesForDog(dogId).length;
          const dog = getDogById(dogs, dogId);
          const dogName = dog?.callName || dog?.name || 'This dog';
          const enrichContext = getEnrichContext();
          const enrichedByTrial = new Map(
            showTrials.map(trial => [
              trial.id,
              enrichElementGroups(
                enrichContext,
                dogId,
                dog,
                trial,
                classesByTrialElement.get(trial.id) ?? []
              ),
            ])
          );
          const readinessItems = readinessByDog.get(dogId) ?? [];

          return (
            <TabsContent key={dogId} value={dogId}>
              <div>
                {existingEntryCount > 0 && (
                  <AlreadyEnteredNotice
                    showId={showId}
                    dogName={dogName}
                    workflowMode={workflowMode}
                  />
                )}
                {readinessItems.length > 0 && (
                  <div
                    className="mb-4 flex flex-wrap items-center gap-3 rounded-md border border-warning/50 bg-warning/10 p-3 text-sm"
                    data-testid="dog-readiness-note"
                  >
                    <span className="basis-full font-medium">
                      {dogName} needs {readinessItems.map(i => i.label).join(' and ')} before
                      classes can be picked.
                    </span>
                    {readinessItems.map(item =>
                      item.fix === 'owner-address' && isOwnAddress ? (
                        <Link
                          key={item.fix}
                          to={OWN_ADDRESS_HREF}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={buttonVariants({ variant: 'outline', size: 'touch' })}
                        >
                          Fix address
                        </Link>
                      ) : (
                        <Button
                          key={item.fix}
                          type="button"
                          variant="outline"
                          size="touch"
                          onClick={() => {
                            if (item.fix === 'registration') {
                              setRegistrationRegistryId(
                                item.registryId ??
                                  resolveConfiguredRegistryId(showTrials[0]?.registryId)
                              );
                              openRegistrationEditor(dogId);
                            } else if (dog?.owner) {
                              setAddressTarget({ dogId, owner: dog.owner });
                            }
                          }}
                        >
                          {item.fix === 'registration' ? 'Fix registration' : 'Fix address'}
                        </Button>
                      )
                    )}
                  </div>
                )}
                {availabilityUnreadable && hasClassGroups && <AvailabilityUnreadableNotice />}
                {showTrials.length === 0 && isTrialsSyncing ? (
                  <div role="status" aria-label="Loading trials" className="space-y-3 py-2">
                    {Array.from({ length: 3 }).map((_, index) => (
                      <Skeleton key={index} className="h-24 rounded-lg" />
                    ))}
                  </div>
                ) : showTrials.length === 0 ? (
                  <NoTrialsAlert isOrganizer={isSecretary || isAdmin} />
                ) : !hasClassGroups ? (
                  <NoClassesAlert
                    trialCount={showTrials.length}
                    isOrganizer={isSecretary || isAdmin}
                  />
                ) : (
                  <div className="space-y-2">
                    {showTrials.map(trial => {
                      const elementGroups = enrichedByTrial.get(trial.id) || [];
                      if (elementGroups.length === 0) return null;

                      const selectedCount = elementGroups.reduce(
                        (count, group) => count + group.levels.filter(l => l.isSelected).length,
                        0
                      );
                      const trialRegistryId = resolveConfiguredRegistryId(trial.registryId);
                      const trialIndex = copyableTrialIds.indexOf(trial.id);
                      const previousId =
                        trialIndex > 0 ? copyableTrialIds[trialIndex - 1] : undefined;
                      const previousHolds =
                        previousId !== undefined &&
                        sourceClasses(enrichedByTrial.get(previousId) ?? []).length > 0;
                      const copyResult =
                        copy.result?.dogId === dogId && copy.result.originTrialId === trial.id
                          ? copy.result
                          : null;

                      return (
                        <TrialSection
                          key={`${trial.id}-${dogId}`}
                          trialName={trial.name || 'Unnamed Trial'}
                          trialDate={trial.trialDate}
                          trialType={trial.trialType}
                          selectedCount={selectedCount}
                          judgeLine={judgesByTrial.get(trial.id)?.trialLine}
                          judgeSummary={judgesByTrial.get(trial.id)?.summary}
                          isExpanded={expandedTrials.has(trial.id)}
                          onToggle={() => toggleTrial(trial.id)}
                          actions={
                            <ClassCopyControls
                              dogName={dogName}
                              previousTrialName={
                                previousHolds && previousId ? copyTrialLabel(previousId) : null
                              }
                              applyToAllLabel={
                                copyableTrialIds.length > 1 &&
                                applyAllScope(elementGroups).classes.length > 0
                                  ? applyAllLabel(
                                      applyAllScope(elementGroups),
                                      copyableTrialIds.length - 1
                                    )
                                  : null
                              }
                              busy={copy.busy}
                              showWorking={
                                copy.busyTrialId === trial.id && copy.busyDogId === dogId
                              }
                              blockedReason={useCartFlow ? blockedReason : null}
                              onCopyPrevious={() =>
                                previousId &&
                                void copy.run(dogId, previousId, 'previous', [trial.id])
                              }
                              onApplyToAll={() =>
                                void copy.run(dogId, trial.id, 'all', copyableTrialIds)
                              }
                              result={copyResult}
                              judgeNotes={copiedJudgeNotes(
                                copyResult,
                                judges.judgeOf,
                                copyTrialLabel
                              )}
                              trialName={copyTrialLabel}
                              onUndo={() => void copy.undo()}
                              onDismiss={copy.dismiss}
                            />
                          }
                        >
                          {elementGroups.map(group => (
                            <ElementCard
                              key={group.element}
                              element={group.element}
                              fee={group.fee}
                              isSingleClass={group.isSingleClass}
                              judges={judgesByTrial.get(trial.id)}
                              dogName={dog?.callName || dog?.name || 'this dog'}
                              levels={group.levels}
                              cartBlockedReason={blockedReason}
                              onToggle={classId =>
                                handleClassToggle(
                                  dogId,
                                  trial.id,
                                  classId,
                                  levelFee(group, classId)
                                )
                              }
                              onFullClassChoice={
                                isStaffWorkflow
                                  ? (classId, choice) =>
                                      onSelectionChange(
                                        setFullClassChoice(classSelections, dogId, classId, choice)
                                      )
                                  : undefined
                              }
                              onAddRegistration={() => {
                                setRegistrationRegistryId(trialRegistryId);
                                openRegistrationEditor(dogId);
                              }}
                              registrationHelp={
                                <NoRegistrationNumberHelp showId={showId} opensInNewTab />
                              }
                              ownerAddressAction={
                                <OwnerAddressAction
                                  isOwnAddress={isOwnAddress}
                                  onEditOwner={() =>
                                    dog?.owner && setAddressTarget({ dogId, owner: dog.owner })
                                  }
                                />
                              }
                            />
                          ))}
                        </TrialSection>
                      );
                    })}
                  </div>
                )}
              </div>
            </TabsContent>
          );
        })}
      </Tabs>

      {handlerAssignments && onHandlerAssignmentChange && handlerClash && (
        <DogHandlerSection
          showId={showId}
          selectedDogs={selectedDogs}
          classSelections={classSelections}
          handlerAssignments={handlerAssignments}
          onHandlerAssignmentChange={onHandlerAssignmentChange}
          existingEntries={existingEntries}
          deferredPairKeys={handlerClash.deferredPairKeys}
        />
      )}

      {handlerAssignments && onHandlerAssignmentChange && handlerClash && (
        <HandlerClashSection
          selectedDogs={selectedDogs}
          classSelections={classSelections}
          existingEntries={existingEntries}
          handlerAssignments={handlerAssignments}
          onHandlerAssignmentChange={onHandlerAssignmentChange}
          deferredPairKeys={handlerClash.deferredPairKeys}
          onDeferredChange={handlerClash.onDeferredChange}
          onPendingChange={handlerClash.onPendingChange}
        />
      )}

      <div className="relative z-[60]">
        <AddRegistrationPanel
          open={registrationDogId !== null}
          onClose={closeRegistrationEditor}
          onSave={saveRegistrationForm}
          announceSaved={false}
          defaultRegistryId={registrationRegistryId}
          className="md:max-w-2xl lg:max-w-3xl"
          dogName={dogs.find(dog => dog.id === registrationDogId)?.callName}
        />
      </div>
      <OwnerAddressFillDialog
        showId={showId}
        target={addressTarget}
        onClose={() => setAddressTarget(null)}
        onSaved={() => {
          setAddressTarget(null);
          void refetch();
        }}
      />
    </div>
  );
};
