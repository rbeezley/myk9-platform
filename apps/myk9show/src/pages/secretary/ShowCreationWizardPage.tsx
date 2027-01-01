import {
  getAllowedWizardSteps,
  getNextAllowedStep,
  wizardStepPosition,
  isWizardRailClickable,
  getPreviousAllowedStep,
} from './ShowCreationWizard/show-creation-wizard-types';
import { usePremiumStatus } from '@/features/premium-import/upload';
import { resolveFocusTrialId } from './ShowCreationWizard/editModeResolution';
import { getEditModeReturnPath } from './ShowCreationWizard/showSaveCompletion';
import { hasUnsavedEditWork } from './ShowCreationWizard/hasUnsavedEditWork';
import { WizardEditModeGuard } from './ShowCreationWizard/WizardEditModeGuard';
import React, { useState, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { logger } from '@/services/LoggingService';
import { DiscardChangesDialog } from '@/components/panels/edit/DiscardChangesDialog';
import { notifications } from '@/lib/notifications';
import { useWizardStore } from '@/store/wizardStore';
import { useWizardDraftRead } from '@/store/wizardDraftRead';
import { useOwnedWizardDraft } from './ShowCreationWizard/useOwnedWizardDraft';
import { useTrialStore } from '@/store/trialStore';
import { useClassStoreCompat } from '@/hooks/useClassStoreCompat';
import { useUserStore } from '@/store/userStore';
import HorizontalProgressIndicator from '@/components/shows/wizard/components/HorizontalProgressIndicator';
import WizardNavigation from '@/components/shows/wizard/components/WizardNavigation';
import {
  WIZARD_STEPS,
  WIZARD_STEP,
  type EditMode,
  type CreatedShow,
  getEditModeTitle,
  getValidationIssuesForStep,
  fieldErrorsFromIssues,
  bannerIssues,
  getValidationScope,
  WizardSuccessOverlay,
  WizardValidationBanner,
  WizardHeader,
  WizardStepContent,
  WizardEditModeGate,
  WizardDraftResumeBanner,
  hasDraftContent,
  shouldOfferDraftResume,
  useEditModeInitialization,
  useWritableEditModeResolution,
  parseEditMode,
} from './ShowCreationWizard';
import { useShowCreationWizardActions } from './ShowCreationWizard/useShowCreationWizardActions';
import { useHasUnsavedCreateWork } from './ShowCreationWizard/useHasUnsavedCreateWork';
import { WizardSelfNavigationContext } from './ShowCreationWizard/WizardSelfNavigationContext';
import { WizardCreateLeaveGuard } from './ShowCreationWizard/WizardCreateLeaveGuard';
import { applyReturnedClubId } from './ShowCreationWizard/applyReturnedClubId';
import { useAddTrialsExistingTrials } from './ShowCreationWizard/useAddTrialsExistingTrials';
import {
  useStepEntryFocus,
  revealFocusedBelowChrome,
  useWizardChromeHeight,
  WIZARD_CONTENT_SCROLL_MARGIN_CLASS,
  WIZARD_SCROLL_MARGIN_CLASS,
} from './ShowCreationWizard/wizardScrollChrome';
import { FieldErrorsProvider, useFieldErrorRegistry } from '@/components/forms';
import { useFailedNextFeedback } from './ShowCreationWizard/useFailedNextFeedback';
import { failedNextAnnouncement } from './ShowCreationWizard/failedNextAnnouncement';
import { createWizardTrialView, savedTrialSources } from '@/utils/wizardTrialNames';
import { isShowListingLive } from '@/features/show-workbench/publishReadiness';

const NO_RETAINED_CLASSES: readonly never[] = [];
const NO_FIELD_ERRORS: Record<string, string> = {};

const ShowCreationWizardPageContent: React.FC = () => {
  const navigate = useNavigate();
  // Raised around the wizard's own navigations (save, confirmed discard) so the edit-mode
  // unsaved-changes guard does not prompt for work the secretary just saved or discarded.
  const selfNavigationRef = useRef(0);
  const [searchParams] = useSearchParams();
  const [isLoading, setIsLoading] = useState(false);
  const [showConfirmDialog, setShowConfirmDialog] = useState(false);
  const [validationExpanded, setValidationExpanded] = useState(false);
  const [hasAttemptedNext, setHasAttemptedNext] = useState(false);
  // Text of the page's one live region: set only by a failed Next, cleared on any step change.
  // Tagged with its step so a step change from inside a step (store goToStep) never speaks it.
  const [failedNext, setFailedNext] = useState<{ step: number; text: string } | null>(null);
  const [createdShow, setCreatedShow] = useState<CreatedShow | null>(null);
  const stepContentRef = useRef<HTMLDivElement>(null);
  const stepsRef = useRef<HTMLDivElement>(null);
  useWizardChromeHeight(stepsRef);
  const validationBannerRef = useRef<HTMLDivElement>(null);
  const revealFailedNext = useFailedNextFeedback(validationBannerRef);
  const { registry: fieldErrorRegistry, registered: registeredFields } = useFieldErrorRegistry();

  // Extract edit mode from URL params. `parseEditMode` allowlists the two modes
  // the app actually links to; previously an unchecked `as` cast turned ANY
  // string into an EditModeType.
  const editMode: EditMode | undefined = parseEditMode(
    searchParams.get('showId'),
    searchParams.get('mode')
  );

  const {
    currentStep,
    completedSteps,
    isDirty,
    setCurrentStep,
    allowedSteps,
    setAllowedSteps,
    markStepCompleted,
    goToStep,
    resetWizard,
    loadEditDraft,
    cloneHydration,
    show,
    trials,
    lastSaved,
  } = useWizardStore();

  // DERIVED, never latched on mount. `getOptimalStorage` returns an async
  // `getItem` on BOTH branches, so zustand's persist middleware hydrates
  // asynchronously in every environment -- a useState initializer here read the
  // pristine store and the banner could never render on the one mount that
  // matters, leaving the removed reset-on-mount with no replacement guard.
  //
  // `!isDirty` is what keeps it from appearing as soon as the secretary types
  // the first character of a genuinely new show: `isDirty` is not persisted, so
  // a rehydrated draft always arrives clean, while live typing sets it true.
  const [resumeDismissed, setResumeDismissed] = useState(false);
  const hasResumableDraft = shouldOfferDraftResume({
    isEditMode: Boolean(editMode),
    dismissed: resumeDismissed,
    isDirty,
    showName: show.name,
    trialCount: trials.length,
  });

  // The launching trial, resolved ONCE against the draft's own trials. Every consumer below
  // (picker focus, Save/Close/Back return, actions) reads this, never the raw URL param.
  const rawFocusTrialId = searchParams.get('trialId');
  const focusTrialId = useMemo(
    () =>
      resolveFocusTrialId(
        editMode,
        rawFocusTrialId,
        trials.map(trial => trial.id)
      ),
    [editMode, rawFocusTrialId, trials]
  );

  const { trials: existingTrials } = useTrialStore();
  // add-trials and add-classes both need this show's CURRENT trials on the device: add-trials
  // to number new ones, add-classes because its draft IS those trials.
  const existingTrialsRead = useAddTrialsExistingTrials(editMode?.showId);
  const existingTrialsReady = existingTrialsRead.ready;
  // Latched: the gate below is for the FIRST load only. A later store re-read must not swap the
  // class step out for a spinner mid-selection.
  const trialsReadyOnceRef = useRef(false);
  if (existingTrialsReady) trialsReadyOnceRef.current = true;
  const persistedNameSources = useMemo(
    () =>
      editMode?.mode === 'add-trials' ? savedTrialSources(existingTrials, editMode.showId) : [],
    [editMode, existingTrials]
  );
  const trialView = useMemo(
    () =>
      createWizardTrialView(
        trials.map(trial => ({
          id: trial.id,
          trialDate: trial.trialDate,
          nameOverride: trial.nameOverride,
        })),
        persistedNameSources
      ),
    [trials, persistedNameSources]
  );
  const { classes: existingClasses } = useClassStoreCompat();
  // Add-classes mode loads the show's stored classes into the draft; validation retains them.
  // The one validation scope every wizard surface below reads (add-classes: class rules only).
  const validationScope = getValidationScope(editMode);
  const retainedClasses = editMode?.mode === 'add-classes' ? existingClasses : NO_RETAINED_CLASSES;
  // The ONE "unsaved work" answer: route guard, Back, Close and draft re-initialization all
  // read this, never the store's raw isDirty (which the class step sets on auto-assignment).
  const hasUnsavedWork = hasUnsavedEditWork({
    editMode,
    storeIsDirty: isDirty,
    trials,
    persistedClasses: retainedClasses,
  });
  // Create mode: work worth a leave prompt (never while the success overlay is up).
  const hasUnsavedCreate = useHasUnsavedCreateWork({
    isEditMode: Boolean(editMode),
    created: createdShow !== null,
  });
  const { people, loadPeople } = useUserStore();

  // Initialize wizard actions
  const { handleCreateShow } = useShowCreationWizardActions({
    editMode,
    focusTrialId,
    trialView,
    setIsLoading,
    selfNavigationRef,
    onCreated: (id, name, passcodes, passcodeError) =>
      setCreatedShow({
        id,
        name,
        ...(show.clubId ? { clubId: show.clubId } : {}),
        passcodes,
        passcodeError: passcodeError ?? null,
      }),
  });

  // NOTE: deliberately no reset-on-mount. It used to destroy the persisted
  // draft on every fresh create, losing the secretary's show setup while a
  // "Save Draft" button claimed the opposite.

  // Pre-select club when navigating from a club details page
  const preselectedClubId = searchParams.get('clubId');
  const { updateShowData } = useWizardStore();
  useEffect(() => {
    applyReturnedClubId(preselectedClubId, editMode, updateShowData);
  }, [preselectedClubId, editMode, updateShowData]);

  // Load people data when page mounts (clubs handled by global store subscriptions)
  useEffect(() => {
    loadPeople();
  }, [loadPeople]);

  // F3: Escape used to raise "You have unsaved changes... leave the wizard?" from
  // anywhere in the form. Removed rather than guarded harder.
  //
  // The listener already skipped when an overlay was open, and still fired, because
  // the failure is a race rather than a missing check: a popover handles Escape,
  // closes itself, and the SAME keypress continues to this window listener, which
  // now correctly observes no open overlay. Opening the club or judge picker and
  // pressing Escape to dismiss it — the reflex the audit describes — therefore
  // offered to discard the whole show.
  //
  // No convention maps Escape to "abandon this form", and nothing is lost by
  // dropping it: `handleClose` owns the deliberate exit (create mode keeps its draft,
  // edit modes confirm).

  // Focus the step's first control shortly after mount or a step change,
  // unless the secretary has already scrolled or focused something (MYK9-764).
  useStepEntryFocus(stepContentRef, currentStep);

  // Is the edit-mode target show available to the same store that will write it?
  const { editModeResolution, retryWritableShow } = useWritableEditModeResolution(editMode);
  // MYK9-716: a draft may skip the entry window, but a live show must keep it.
  const requireEntryWindow =
    editModeResolution.state === 'resolved' && isShowListingLive(editModeResolution.show.status);

  const draftReady = useWizardDraftRead();
  const { officialsUnavailable, resetInitialization } = useEditModeInitialization({
    editMode,
    editModeResolution,
    existingTrials,
    existingClasses,
    people,
    isDirty: hasUnsavedWork,
    // add-classes builds its draft FROM the trial list, so it waits for the list. add-trials
    // builds an empty trial set and must not wait for the trial list (a stale draft would show).
    trialsReady: editMode?.mode !== 'add-classes' || existingTrialsReady,
    draftReady,
    loadDraft: loadEditDraft,
  });

  const handleRetryWritableShow = useCallback(() => {
    resetInitialization();
    retryWritableShow();
  }, [resetInitialization, retryWritableShow]);

  // add-classes closes where Save returns: the launching trial (where the retired Add Classes
  // panel left her) when it resolves, otherwise the show. Other modes keep the shows list.
  const closeTarget =
    editMode?.mode === 'add-classes'
      ? getEditModeReturnPath(editMode.showId, focusTrialId)
      : '/shows';

  // Handle wizard close. Create mode keeps its draft (the store persists it and the resume
  // banner offers "Start a new show" next visit), so leaving loses nothing and asks nothing
  // (MYK9-1793). Edit modes rebuild from what is stored, so their unsaved work is confirmed.
  const isEditMode = Boolean(editMode);
  const handleClose = useCallback(() => {
    if (hasUnsavedWork && isEditMode) {
      setShowConfirmDialog(true);
      return;
    }
    // Said once, and only for a draft the resume banner would offer back: auto-fill alone
    // marks the form dirty, and "kept" would then describe a show that does not exist.
    if (!isEditMode && hasDraftContent({ showName: show.name, trialCount: trials.length })) {
      notifications.info('We kept this show so you can finish it later.');
    }
    // Cancel / Back is the deliberate exit (MYK9-1793): the toast above says the show is kept,
    // so it never opens the leave prompt that sidebar links and browser Back get.
    selfNavigationRef.current += 1;
    try {
      navigate(closeTarget);
    } finally {
      selfNavigationRef.current -= 1;
    }
  }, [hasUnsavedWork, isEditMode, show.name, trials.length, navigate, closeTarget]);

  // Create mode persists as she types, so once she leaves nothing is "unsaved". Clearing the
  // flag on the way out is what lets the resume banner (hidden while dirty) appear when she
  // comes back without a page reload; without it she silently inherits the old show's fields.
  useEffect(() => {
    if (isEditMode) return undefined;
    return () => useWizardStore.getState().setDirty(false);
  }, [isEditMode]);

  // Handle confirmation dialog result
  const handleConfirmClose = useCallback(() => {
    resetWizard();
    selfNavigationRef.current += 1;
    try {
      navigate(closeTarget);
    } finally {
      selfNavigationRef.current -= 1;
    }
    setShowConfirmDialog(false);
  }, [resetWizard, navigate, closeTarget]);

  // Lock the step set for the edit mode (add-classes: Classes + Review only). Re-asserted when
  // the store value changes so a mid-session resetWizard cannot silently unlock it.
  const modeAllowedSteps = getAllowedWizardSteps(editMode);
  useEffect(() => {
    if (allowedSteps !== modeAllowedSteps) setAllowedSteps(modeAllowedSteps);
  }, [allowedSteps, modeAllowedSteps, setAllowedSteps]);
  // The lock belongs to this page visit: leaving must not strand it on the next wizard.
  useEffect(() => () => setAllowedSteps(null), [setAllowedSteps]);

  // Navigation handlers
  const handleBack = useCallback(() => {
    if (cloneHydration.status === 'hydrating') return;
    const previous = getPreviousAllowedStep(modeAllowedSteps, currentStep);
    if (previous !== null) {
      setFailedNext(null);
      setCurrentStep(previous);
    } else {
      handleClose();
    }
  }, [cloneHydration.status, currentStep, modeAllowedSteps, setCurrentStep, handleClose]);

  const handleStepClick = useCallback(
    (step: number) => {
      setFailedNext(null);
      goToStep(step);
    },
    [goToStep]
  );

  // The step's number among the steps this mode visits, matching the progress indicator.
  const stepPosition = wizardStepPosition(modeAllowedSteps, currentStep);

  // A premium being read pauses the form, Next included (MYK9-3040).
  const readingPremium = usePremiumStatus().status === 'reading';
  const handleNext = useCallback(async () => {
    if (cloneHydration.status === 'hydrating' || readingPremium) return;
    setHasAttemptedNext(true);

    // Check validation before allowing navigation
    const issues = getValidationIssuesForStep(
      currentStep,
      show,
      trials,
      trialView,
      retainedClasses,
      { requireEntryWindow },
      validationScope
    );
    if (issues.length > 0) {
      // Validation failed: show each error beside its field and focus the first one. Next
      // stays enabled (see canGoNext) so this click actually fires instead of the button
      // sitting disabled with no explanation.
      setValidationExpanded(true);
      const text = failedNextAnnouncement(issues);
      // A live region speaks only when its text changes, so an identical repeat failure
      // alternates a trailing no-break space (screen readers ignore it) to be heard again.
      setFailedNext(prev => ({
        step: currentStep,
        text: prev?.step === currentStep && prev.text === text ? `${text}\u00a0` : text,
      }));
      revealFailedNext(issues.flatMap(issue => (issue.field === null ? [] : [issue.field])));
      return;
    }

    setFailedNext(null);
    setIsLoading(true);

    try {
      // Mark step complete only after validation passes
      markStepCompleted(currentStep);

      const next = getNextAllowedStep(modeAllowedSteps, currentStep);
      if (next !== null) {
        setCurrentStep(next);
        setHasAttemptedNext(false); // Reset for next step
      }
    } catch (error) {
      logger.error('Error in wizard navigation', 'wizard', {}, error as Error);
    } finally {
      setIsLoading(false);
    }
  }, [
    currentStep,
    cloneHydration.status,
    readingPremium,
    markStepCompleted,
    setCurrentStep,
    show,
    trials,
    trialView,
    retainedClasses,
    requireEntryWindow,
    revealFailedNext,
    validationScope,
  ]);

  // Step navigation validation
  const canGoBack = !isLoading && cloneHydration.status !== 'hydrating';

  // Get validation messages for current step
  const validationIssues = getValidationIssuesForStep(
    currentStep,
    show,
    trials,
    trialView,
    retainedClasses,
    { requireEntryWindow },
    validationScope
  );

  // The failed-Next sentence is spent once its step's issues clear or the step changes by any
  // path (Back, a step click, or the store from inside a step): drop it here, during render, so it
  // can never come back later and be spoken again without a new failed Next.
  if (failedNext && (failedNext.step !== currentStep || validationIssues.length === 0)) {
    setFailedNext(null);
  }

  // Keep Next clickable whenever we're not mid-submit. It is deliberately NOT
  // gated on validation: a disabled Next just sits there doing nothing when the
  // step is incomplete (the secretary clicks and is left guessing). Now the
  // click always fires handleNext, which either advances or surfaces the
  // validation banner + inline "N items remaining" hint. Decoupled from
  // completedSteps to avoid auto-advance from markStepCompleted side effects
  // during re-renders.
  const canGoNext = !isLoading && !readingPremium && cloneHydration.status !== 'hydrating';

  // The top banner lists only what belongs to no single field; the rest sits under its field.
  const bannerMessages = bannerIssues(validationIssues, registeredFields).map(i => i.message);
  const fieldErrors = hasAttemptedNext ? fieldErrorsFromIssues(validationIssues) : undefined;

  // Wizard state is reset explicitly on an edit-mode discard (handleConfirmClose), by
  // "Start a new show" on the resume banner, or on successful creation (saveShow). Leaving
  // never clears the form: the Zustand persist middleware preserves it across navigations so
  // users don't lose work if they briefly leave the page (only the dirty flag is cleared).

  return (
    <WizardSelfNavigationContext.Provider value={selfNavigationRef}>
      <div className="min-h-screen bg-background">
        {/* Success overlay — shown after show creation, before navigating away */}
        {createdShow && (
          <WizardSuccessOverlay
            createdShow={createdShow}
            onReviewShow={href => {
              setCreatedShow(null);
              resetWizard();
              selfNavigationRef.current += 1;
              try {
                navigate(href);
              } finally {
                selfNavigationRef.current -= 1;
              }
            }}
          />
        )}

        <WizardCreateLeaveGuard
          hasUnsavedWork={hasUnsavedCreate}
          selfNavigationRef={selfNavigationRef}
        />
        <WizardEditModeGuard
          editMode={editMode}
          hasUnsavedWork={hasUnsavedWork}
          selfNavigationRef={selfNavigationRef}
        />

        {/* Header with breadcrumb and back button */}
        <WizardHeader editMode={editMode} onClose={handleClose} />

        <div className="container mx-auto max-w-6xl px-4 pb-8 pt-4 sm:px-6 sm:pt-6">
          {/* Title */}
          <h2 className="text-base font-semibold mb-4 text-foreground">
            {getEditModeTitle(editMode) ?? 'Add Show'}
          </h2>

          {/* Horizontal step indicator — sticky under the page header so the
              steps stay visible while the form scrolls. Kept a direct child of
              the tall container (not nested in a short title wrapper) so it
              sticks for the whole scroll, not just while the title is on screen.

              The offset is the fixed app chrome (--app-top-inset) PLUS the
              wizard header, which is itself sticky right above it and whose
              measured height WizardHeader publishes as
              --show-wizard-header-height. A hard-coded top-16 (64px) put this
              behind both on a phone, where the breadcrumb wraps. */}
          <div
            ref={stepsRef}
            data-testid="show-creation-wizard-steps"
            className="sticky top-[calc(var(--app-top-inset,3rem)+var(--show-wizard-header-height,4rem))] z-30 mb-4 border-b border-border bg-background py-2 sm:mb-6"
          >
            <HorizontalProgressIndicator
              steps={WIZARD_STEPS}
              currentStep={currentStep}
              completedSteps={completedSteps}
              variant="compact"
              allowedSteps={modeAllowedSteps}
              className="sm:max-w-xl"
              {...(isWizardRailClickable(editMode) ? { onStepClick: handleStepClick } : {})}
            />
          </div>

          {/* Main Content — flat cream worksheet region (not a card) so the inner
              step cards are the single lifting card layer, never card-in-card. */}
          <div className="relative flex min-h-[560px] flex-col overflow-hidden rounded-2xl border border-border bg-background sm:min-h-[700px]">
            {hasResumableDraft && (
              <WizardDraftResumeBanner
                lastSaved={lastSaved}
                onStartFresh={() => {
                  resetWizard();
                  setResumeDismissed(true);
                }}
              />
            )}

            {officialsUnavailable && validationScope === 'full' && (
              <div
                className="border-b border-warning/30 bg-warning/10 px-4 py-3 text-sm text-foreground sm:px-6"
                role="alert"
              >
                We couldn&rsquo;t load this show&rsquo;s current officials, so the Officials fields
                below may look empty even if people are already assigned. Check them before saving.
              </div>
            )}

            {/* Collapsible Validation Banner — only shown after user clicks Next.
                Wrapped so handleNext can scroll it into view on a failed attempt. */}
            {/* One persistent live region, always mounted and changed only by a failed Next.
                Field callouts carry no live role, and focus reaches the first invalid control
                before its description mounts, so this is what a screen reader hears. */}
            <p role="status" data-testid="wizard-failed-next-status" className="sr-only">
              {failedNext?.step === currentStep && validationIssues.length > 0
                ? failedNext.text
                : ''}
            </p>
            {hasAttemptedNext && bannerMessages.length > 0 && (
              <div ref={validationBannerRef} className={WIZARD_SCROLL_MARGIN_CLASS}>
                <WizardValidationBanner
                  messages={bannerMessages}
                  expanded={validationExpanded}
                  onToggle={() => setValidationExpanded(!validationExpanded)}
                />
              </div>
            )}

            {/* Step Content with Transition */}
            <div className="relative flex-1 overflow-auto">
              <div
                ref={stepContentRef}
                key={currentStep}
                onFocus={revealFocusedBelowChrome}
                className={`animate-in fade-in slide-in-from-right-4 p-4 duration-300 sm:p-8 ${WIZARD_CONTENT_SCROLL_MARGIN_CLASS}`}
                role="region"
                aria-label={`Step ${stepPosition}: ${WIZARD_STEPS.find(step => step.id === currentStep)?.label}`}
              >
                {editModeResolution.state === 'loading' ||
                editModeResolution.state === 'unavailable' ||
                (editMode && !draftReady) ? (
                  // Also held while the saved draft is unread: the edit draft has not loaded
                  // yet, so the steps would show (and Save would write) the pre-load store.
                  <WizardEditModeGate
                    state={editModeResolution.state === 'unavailable' ? 'unavailable' : 'loading'}
                    onRetry={handleRetryWritableShow}
                    onLeave={() => navigate('/shows')}
                  />
                ) : editMode?.mode === 'add-classes' && !trialsReadyOnceRef.current ? (
                  <WizardEditModeGate
                    state={existingTrialsRead.readStatus === 'error' ? 'unavailable' : 'loading'}
                    waitingFor="trials"
                    onRetry={() => void existingTrialsRead.retry?.()}
                    onLeave={() => navigate('/shows')}
                  />
                ) : (
                  <FieldErrorsProvider
                    errors={fieldErrors ?? NO_FIELD_ERRORS}
                    registry={fieldErrorRegistry}
                  >
                    <WizardStepContent
                      currentStep={currentStep}
                      editMode={editMode}
                      focusTrialId={focusTrialId}
                      trialView={trialView}
                      existingTrialsReady={existingTrialsReady}
                      existingClasses={existingClasses}
                      hasAttemptedNext={hasAttemptedNext}
                      isLoading={isLoading}
                      onCreateShow={handleCreateShow}
                      onBack={handleBack}
                      officialsUnknown={officialsUnavailable}
                      existingTrialsReadStatus={existingTrialsRead.readStatus}
                      existingTrialsReadError={existingTrialsRead.readError}
                      onRetryExistingTrials={existingTrialsRead.retry}
                      persistedOrganization={
                        editModeResolution.state === 'resolved'
                          ? editModeResolution.show.organization
                          : undefined
                      }
                    />
                  </FieldErrorsProvider>
                )}
              </div>
            </div>

            {/* Navigation - Fixed at bottom, hidden on Review step */}
            {currentStep < WIZARD_STEP.REVIEW && (
              <div className="relative border-t bg-muted/20 p-4 sm:p-6 rounded-b-2xl">
                <WizardNavigation
                  currentStep={currentStep}
                  totalSteps={WIZARD_STEP.REVIEW + 1}
                  firstStep={editMode ? WIZARD_STEP.BASICS : WIZARD_STEP.START}
                  hideNext={currentStep === WIZARD_STEP.START}
                  canGoBack={canGoBack}
                  canGoNext={canGoNext}
                  onBack={handleBack}
                  onNext={handleNext}
                  isLoading={isLoading}
                  remainingIssueCount={validationIssues.length}
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Edit modes only: Cancel in create mode keeps the draft and never asks. */}
      <DiscardChangesDialog
        open={showConfirmDialog}
        onOpenChange={setShowConfirmDialog}
        onDiscard={handleConfirmClose}
      />
    </WizardSelfNavigationContext.Provider>
  );
};

/**
 * Keys the whole wizard by its edit target. Query-string navigation between shows (or modes)
 * keeps this route mounted, so every latch, ref and effect guard below (trials-readiness
 * latch, self-navigation counter, init guard, scroll/validation state) would otherwise carry
 * the previous show's state into the next one. A remount makes that impossible by
 * construction. Create mode has no target and keeps one stable key.
 */
const ShowCreationWizardPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const target = parseEditMode(searchParams.get('showId'), searchParams.get('mode'));
  // An Add trials / Add classes visit sets the new-show draft aside and leaves its own draft
  // in memory when it ends. Add Show puts the new-show draft back BEFORE anything renders, so
  // no step ever mounts (or auto-fills) over an existing show's fields (MYK9-1794).
  const ownsDraft = useOwnedWizardDraft();
  const mustRestoreNewShowDraft = useWizardStore(
    state => target === undefined && state.parkedCreateDraft !== null
  );
  useLayoutEffect(() => {
    if (mustRestoreNewShowDraft) useWizardStore.getState().endEditVisit();
  }, [mustRestoreNewShowDraft]);
  if (!ownsDraft || mustRestoreNewShowDraft) return null;
  return (
    <ShowCreationWizardPageContent key={target ? `${target.mode}:${target.showId}` : 'create'} />
  );
};

export default ShowCreationWizardPage;
