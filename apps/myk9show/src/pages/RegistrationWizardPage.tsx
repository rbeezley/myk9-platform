/**
 * Registration Wizard Page
 *
 * Full-page wizard for show registration with a horizontal step indicator.
 * Replaces the old dialog-based RegistrationWorkflow.
 *
 * All stateful orchestration lives in `useRegistrationWizard`; this file is
 * intentionally thin — chrome, step indicator, and step content wired to the
 * hook's values and handlers.
 */

import { PracticeShowNotice } from '@/components/shows/PracticeShow';
import { useState } from 'react';
import { summaryPaymentMethod } from '@/features/registration/secretaryReceivedPayment';
import { useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, HelpCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { helpUrl } from '@/lib/help';
import { cn } from '@/lib/utils';
import type { PaymentMethod, PaymentDetails } from '@/types/show-registration-types';
import type { EntryStatus } from '@/types/show-registration-types';
import { useShowStore } from '@/store/showStore';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { RegistrationErrorBoundary } from '@/components/common/ErrorBoundary';
import { DraftManager } from '@/components/shows/RegistrationWorkflow/DraftManager';
import { DraftIndicator } from '@/components/shows/RegistrationWorkflow/DraftIndicator';
import { RegistrationProvider } from '@/context/RegistrationContext';
import HorizontalProgressIndicator from '@/components/shows/wizard/components/HorizontalProgressIndicator';
import { WizardTitleLine } from '@/components/shows/wizard/components/WizardTitleLine';
import WizardNavigation from '@/components/shows/wizard/components/WizardNavigation';
import { ReceiptExits } from '@/components/shows/wizard/components/ReceiptExits';
import { WorkflowStepContent } from '@/components/shows/RegistrationWorkflow/WorkflowStepContent';
import { DrawFiledReceipt } from '@/components/shows/RegistrationWorkflow/DrawFiledReceipt';
import { RegistrationWizardShell } from '@/components/shows/RegistrationWorkflow/RegistrationWizardShell';
import { EntriesPanel } from '@/components/shows/RegistrationWorkflow/EntriesPanel';
import {
  useEntriesPanelGroups,
  useRemoveEntryLine,
} from '@/components/shows/RegistrationWorkflow/EntriesPanel/useEntriesPanelData';
import { CreatedInSessionProvider } from '@/components/shows/RegistrationWorkflow/CreatedInSessionContext';
import { BlockedStepJump } from './RegistrationWizardPage/BlockedStepJump';
import { WizardLeaveGuard } from './RegistrationWizardPage/WizardLeaveGuard';
import { WizardCrumbs } from './RegistrationWizardPage/WizardCrumbs';
import { EntriesClosedNotice } from './RegistrationWizardPage/EntriesClosedNotice';
import { ShowMissingNotice } from './RegistrationWizardPage/ShowMissingNotice';
import { useRegistrationWizard } from './RegistrationWizardPage/useRegistrationWizard';
import { useFocusStepHeading } from './RegistrationWizardPage/useFocusStepHeading';
import { useHoldBackgroundReads } from './RegistrationWizardPage/useHoldBackgroundReads';
import { useEntryDogHandoff } from './RegistrationWizardPage/useEntryDogHandoff';
import { useOnlyDogPreselect } from './RegistrationWizardPage/useOnlyDogPreselect';
import { useOwnAddressPrompt } from './RegistrationWizardPage/useOwnAddressPrompt';
import { OwnAddressDialog } from '@/components/shows/RegistrationWorkflow/OwnAddressForm';
import { usePaymentSubmitLabel } from './RegistrationWizardPage/usePaymentAmountDue';
import { EMPTY_ENTRY_NOTICE } from './RegistrationWizardPage/proceedGating';
import {
  buildAddAnotherEntrySearch,
  STAFF_RECEIPT_ADD_ANOTHER_LABEL,
  STAFF_RECEIPT_DONE_LABEL,
} from './RegistrationWizardPage.routes';

/** Stable id so the Next button can point at the blocked-reason text. */
const PROCEED_BLOCKED_ID = 'registration-wizard-blocked-reason';
const SLOW_SUBMIT_MESSAGE = "Still working on your entry. Please don't refresh or press Back.";

function RegistrationWizardContent({ onStartAnother }: { onStartAnother: () => void }) {
  const wiz = useRegistrationWizard();
  const {
    scrollTopRef,
    exitTarget,
    workflowLabel,
    sidebarTitle,
    workflowSubtitle,
    currentShow,
    steps,
    currentStep,
    completedSteps,
    currentStepId,
    entryCloseAvailability,
    isLastStep,
    savesOnDevice,
    currentWorkflowMode,
    handleStepClick,
    draftLoad,
    draftDelete,
    availableDrafts,
    hasUnsavedChanges,
    handleDraftLoaded,
    currentWorkflowConfig,
    registrationData,
    optimisticState,
    showId,
    registrationId,
    registrationNumber,
    liveTotalFees,
    liveFeeCalculation,
    formHeldCents,
    deskFormOutcome,
    staffCardRequest,
    entryWindowTimezoneState,
    paymentDetailsRef,
    receivedMethod,
    paymentResolution,
    canDeclareJuniorHandler,
    juniorHandlerDogIds,
    setJuniorHandlerDog,
    classSelections,
    capacityReady,
    capacityError,
    capacityUnavailable,
    refetchClassAvailability,
    waitlistClassIds,
    noEntryFeeClassIds,
    blockedClassIds,
    ownEntryCrowdingNotices,
    waitlistOnly,
    drawEntry,
    drawFiled,
    armbandAssignments,
    entryOutcomes,
    createdEntryOutcomes,
    ownerResolution,
    dogsLoading,
    dogsReady,
    dogsError,
    resumeDataLoading,
    dogsIdentityPending,
    retryDogLoad,
    agreedToEntryAgreement,
    setAgreedToEntryAgreement,
    clubWaivers,
    followClub,
    setEntryStatus,
    handleDogSelectionChange,
    handleClassSelectionChange,
    handleHandlerAssignmentChange,
    handlerClashDeferred,
    setHandlerClashDeferred,
    handlerClashBlocking,
    setHandlerClashPending,
    setCartOpenFailed,
    setFullChoiceUnanswered,
    setClassCopyBusy,
    handlePaymentMethodChange,
    handlePaymentMethodClear,
    handlePaymentDetailsChange,
    handleEntryStatusChange,
    proceedBlocked,
    emptyEntryNoticeShown,
    canProceed,
    isSubmitting,
    handleNext,
    ownAddressNeeded,
    handleBack,
    handleExit,
  } = wiz;
  useHoldBackgroundReads(dogsReady || !!dogsError);

  // Dog Details' "Enter a show" carries `?dogId=` here (MYK9-519).
  useEntryDogHandoff(wiz);
  // An exhibitor's only dog arrives ticked, without counting as a started entry (MYK9-1795).
  useOnlyDogPreselect(wiz);

  const showBlockedReason = !!proceedBlocked && !isSubmitting;
  const addressPrompt = useOwnAddressPrompt({
    asking: currentStepId === 'dog-selection' && ownAddressNeeded,
    onNext: handleNext,
  });
  // True only while the exhibitor's OWN clearing of the dog step is the reason
  // the selection is empty. Picking dogs again resets it, so a later genuine
  // return to an empty dog step can offer the saved entry again.
  const [clearedDogSelection, setClearedDogSelection] = useState(false);

  // "Your entries" — the wizard's single running total. Mounted on every step
  // except the Receipt, which has nothing left to total and keeps its own
  // ReceiptExits footer at every width.
  const isPaymentStep = currentStepId === 'payment';
  const panelGroups = useEntriesPanelGroups({
    selectedDogIds: registrationData.selectedDogs,
    feeCalculation: liveFeeCalculation,
  });
  const { removeLine, removingLineKey } = useRemoveEntryLine(
    classSelections,
    handleClassSelectionChange,
    currentWorkflowMode === 'exhibitor'
  );
  // ONE WizardNavigation, repositioned — not a desktop copy and a phone copy.
  // Below `lg` it belongs to the entries bar (design.md decision 4); from `lg`
  // up it sits in the sticky "Your entry" aside, which stays in view while a
  // long step scrolls, so Next is never a scroll away (MYK9-1742). Two rendered
  // copies would double the tab stops and the blocked-reason `aria-describedby`
  // target.
  const isDesktopLayout = useMediaQuery('(min-width: 1024px)', true);
  const isStaff = currentWorkflowMode !== 'exhibitor';
  const paymentSubmitLabel = usePaymentSubmitLabel({
    selectedMethod: registrationData.paymentMethod,
    paymentResolution,
    staffWorkflow: isStaff,
    waitlistOnly: waitlistOnly || drawEntry,
    drawEntry,
    feeCalculation: liveFeeCalculation,
    capacityReady,
    feeTier: entryWindowTimezoneState,
  });

  // The reason travels WITH the navigation, rendered once wherever the buttons
  // are, so `aria-describedby` always resolves to a visible node.
  const wizardNavigation = (className?: string) => (
    <>
      <p
        id={PROCEED_BLOCKED_ID}
        role="status"
        className={cn('mb-3 text-sm text-muted-foreground', !showBlockedReason && 'sr-only')}
      >
        {showBlockedReason ? proceedBlocked : ''}
      </p>
      <BlockedStepJump
        handlerClash={showBlockedReason && handlerClashBlocking}
        reason={showBlockedReason ? proceedBlocked : null}
      />
      <WizardNavigation
        currentStep={currentStep}
        totalSteps={steps.length}
        canGoBack={true}
        canGoNext={canProceed()}
        onBack={handleBack}
        onNext={addressPrompt.next}
        nextLabel={currentStepId === 'payment' ? paymentSubmitLabel : 'Next'}
        backLabel={currentStep === 0 ? 'Cancel' : 'Back'}
        isLoading={isSubmitting}
        slowLoadingMessage={isPaymentStep && !isStaff ? SLOW_SUBMIT_MESSAGE : undefined}
        {...(className ? { className } : {})}
        {...(showBlockedReason ? { blockedReasonId: PROCEED_BLOCKED_ID } : {})}
      />
    </>
  );

  // `navigation` is the phone bar, `asideNavigation` the desktop aside: one copy.
  const entriesPanel =
    entryCloseAvailability.canEnter && !isLastStep ? (
      <EntriesPanel
        groups={panelGroups}
        variant={isPaymentStep ? 'payment' : 'default'}
        {...(isDesktopLayout
          ? { asideNavigation: wizardNavigation('mt-0 border-t-0 border-b pt-0 pb-4') }
          : {
              navigation: wizardNavigation(
                // MYK9-3885: at large text "Submit, bring check to show" wraps and the button
                // grows, instead of running off the side of the phone.
                'mt-0 gap-2 border-t-0 pt-0 [&>div]:min-w-0 [&>div]:max-w-full [&_button]:h-auto [&_button]:whitespace-normal [&_button]:px-3 max-[359px]:[&_svg]:hidden'
              ),
            })}
        capacityReady={capacityReady}
        capacityUnavailable={capacityUnavailable}
        feeTier={entryWindowTimezoneState}
        waitlistClassIds={waitlistClassIds}
        waitlistOnly={waitlistOnly || drawEntry}
        noEntryFeeClassIds={noEntryFeeClassIds}
        staffWorkflow={isStaff}
        {...(isPaymentStep
          ? {
              // MYK9-3798: the mail-in default is "received"; say so only once cash or check is picked.
              paymentMethod: summaryPaymentMethod(
                paymentResolution.effectivePaymentMethod,
                receivedMethod
              ),
              feeCalculation: liveFeeCalculation,
              onRemoveLine: removeLine,
              removingLineKey,
            }
          : {})}
      />
    ) : null;

  const stepHeadingRef = useFocusStepHeading(currentStep);

  return (
    <RegistrationErrorBoundary>
      <WizardLeaveGuard submitted={isLastStep} />
      <OwnAddressDialog {...addressPrompt.dialog} />
      <RegistrationWizardShell
        rootRef={scrollTopRef}
        flatOnPhone={!entryCloseAvailability.canEnter || currentStepId === 'class-selection'}
        {...(entriesPanel ? { aside: entriesPanel } : {})}
        header={
          <div className="container mx-auto max-w-7xl px-4 pb-3 pt-1 sm:px-6 sm:pt-3">
            <div className="flex flex-wrap items-center gap-3 sm:gap-4">
              {/* size="touch", not "default": default is h-10 (measured 181x40
                  in Chrome), under the 44px floor. The sibling exit on the
                  entry-closed panel already carries min-h-[44px]; this one is
                  the only way out of the wizard on every other step. */}
              <Button
                variant="ghost"
                size="touch"
                onClick={handleExit}
                className="gap-2 hover:-translate-y-0.5 transition-all duration-300"
              >
                <ArrowLeft className="h-4 w-4" />
                {exitTarget.label}
              </Button>
              <WizardCrumbs
                showId={showId ?? currentShow?.id}
                showName={currentShow?.name}
                workflowLabel={workflowLabel}
              />
              {/* Contextual deep-link to the guide for whoever is actually driving
                  the wizard. F17: this always pointed at the exhibitor guide, so a
                  secretary taking a mail-in or late entry was sent to instructions
                  written for the person entering their own dog. */}
              <a
                href={helpUrl(
                  currentWorkflowMode === 'exhibitor' ? 'exhibitor-guide' : 'secretary-guide'
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="ml-auto flex min-h-11 items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
              >
                <HelpCircle className="h-4 w-4" />
                Help
              </a>
            </div>

            {/* One title line and one compact stepper (MYK9-2990). */}
            <div className="mt-1 sm:mt-3">
              <WizardTitleLine
                title={sidebarTitle}
                showName={currentShow?.name}
                subtitle={workflowSubtitle || undefined}
                titleHiddenOnPhone={!isStaff}
              />
              {/* No steps when entries are closed: there is no wizard to progress through. */}
              {entryCloseAvailability.canEnter && (
                <div className="mt-2">
                  <HorizontalProgressIndicator
                    variant="compact"
                    steps={steps}
                    currentStep={currentStep}
                    completedSteps={completedSteps}
                    onStepClick={handleStepClick}
                    trailing={
                      !isLastStep && !isStaff ? (
                        <DraftIndicator hasUnsavedChanges={!!hasUnsavedChanges} />
                      ) : undefined
                    }
                  />
                </div>
              )}
            </div>
          </div>
        }
        footer={
          entryCloseAvailability.canEnter && isLastStep ? (
            <ReceiptExits
              isExhibitor={!isStaff}
              showId={showId}
              onDone={handleNext}
              {...(isStaff
                ? {
                    doneLabel: STAFF_RECEIPT_DONE_LABEL,
                    onAddAnother: onStartAnother,
                    addAnotherLabel: STAFF_RECEIPT_ADD_ANOTHER_LABEL,
                  }
                : {})}
              isLoading={isSubmitting}
            />
          ) : null
        }
      >
        <PracticeShowNotice show={currentShow} />
        {entryCloseAvailability.canEnter && (
          <>
            <div>
              {/* The step's name is already on the stepper line, so this heading is for assistive
                  tech and focus only (MYK9-2990): showing it again cost a row on a phone. */}
              <h2 ref={stepHeadingRef} tabIndex={-1} className="sr-only">
                {steps[currentStep]?.label}
                <span className="sr-only">{` — step ${currentStep + 1} of ${steps.length}`}</span>
              </h2>
              {!isLastStep && (
                <DraftManager
                  loadDraft={draftLoad}
                  deleteDraft={draftDelete}
                  availableDrafts={availableDrafts}
                  onDraftLoaded={handleDraftLoaded}
                  showResume={
                    currentWorkflowMode === 'exhibitor' &&
                    currentStepId === 'dog-selection' &&
                    !clearedDogSelection &&
                    registrationData.selectedDogs.length === 0
                  }
                  dogsReady={dogsReady}
                  loadError={!!dogsError}
                  loadingDogs={resumeDataLoading}
                  identityPending={dogsIdentityPending}
                  onRetryDogs={retryDogLoad}
                />
              )}
            </div>
          </>
        )}

        {!entryCloseAvailability.canEnter ? (
          <EntriesClosedNotice
            notYetOpen={entryCloseAvailability.unavailableReason === 'not_yet_open'}
            reason={entryCloseAvailability.reason}
            recoveryHref={entryCloseAvailability.recoveryHref}
            closedShowHref={
              entryCloseAvailability.unavailableReason === 'show_closed' && showId
                ? `/shows/${showId}`
                : undefined
            }
            exitLabel={exitTarget.label}
            onExit={handleExit}
            dayOfEntries={currentShow?.acceptsDayOfEntries === true}
            drawPending={entryCloseAvailability.unavailableReason === 'draw_pending'}
          />
        ) : (
          <>
            {emptyEntryNoticeShown && (
              <div
                role="alert"
                className="mb-4 rounded-md border border-border bg-muted/40 px-4 py-3 text-sm"
              >
                {EMPTY_ENTRY_NOTICE}
              </div>
            )}
            {/* Multi-owner / orphan-owner cart guard */}
            {currentStepId === 'dog-selection' &&
              registrationData.selectedDogs.length > 0 &&
              !ownerResolution.ok && (
                <div
                  role="alert"
                  className="mb-4 rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
                >
                  {ownerResolution.owners.length >= 2
                    ? "Entries are made for one exhibitor at a time. The selected dogs belong to multiple owners. Please remove all but one owner's dogs before continuing."
                    : 'One or more selected dogs has no owner on file. An entry must belong to an exhibitor. Please add an owner to the dog (or remove it from your entry) before continuing.'}
                </div>
              )}

            {/* The page h1 is the wizard title and the step components render
                h3s, so without this the heading tree skips a level. It also
                gives a screen-reader user the current step by name at the point
                the step's own content begins. */}
            {/* Step content */}
            {drawFiled && currentStepId === 'confirmation' ? (
              <DrawFiledReceipt showId={showId} filed={drawFiled} />
            ) : (
              <WorkflowStepContent
                paymentResolution={paymentResolution}
                currentStepId={currentStepId}
                currentWorkflowConfig={currentWorkflowConfig}
                currentWorkflowMode={currentWorkflowMode}
                registrationData={registrationData}
                optimisticState={optimisticState}
                showId={showId}
                registrationId={registrationId}
                registrationNumber={registrationNumber}
                currentRegistrationTotalFees={liveTotalFees}
                desk={{ formHeldCents, outcome: deskFormOutcome }}
                staffCardRequest={staffCardRequest}
                capacityReady={capacityReady}
                capacityError={capacityError}
                capacityUnavailable={capacityUnavailable}
                onRetryAvailability={refetchClassAvailability}
                waitlistClassIds={waitlistClassIds}
                blockedClassIds={blockedClassIds}
                ownEntryCrowdingNotices={ownEntryCrowdingNotices}
                waitlistOnly={waitlistOnly || drawEntry}
                drawEntry={drawEntry}
                armbandAssignments={armbandAssignments}
                entryOutcomes={entryOutcomes}
                createdEntryOutcomes={createdEntryOutcomes}
                onDogSelectionChange={dogIds => {
                  setClearedDogSelection(dogIds.length === 0);
                  handleDogSelectionChange(dogIds);
                }}
                onClassSelectionChange={handleClassSelectionChange}
                onHandlerAssignmentChange={handleHandlerAssignmentChange}
                handlerClash={{
                  deferredPairKeys: handlerClashDeferred,
                  onDeferredChange: setHandlerClashDeferred,
                  onPendingChange: setHandlerClashPending,
                }}
                onCartOpenFailedChange={setCartOpenFailed}
                onFullChoiceUnansweredChange={setFullChoiceUnanswered}
                onClassCopyBusyChange={setClassCopyBusy}
                onPaymentMethodChange={(method: PaymentMethod) => handlePaymentMethodChange(method)}
                onPaymentMethodClear={handlePaymentMethodClear}
                getPaymentDetails={() => paymentDetailsRef.current}
                onPaymentDetailsChange={(details: PaymentDetails) =>
                  handlePaymentDetailsChange(details)
                }
                onEntryStatusChange={(regId: string, status: EntryStatus, reason?: string) =>
                  handleEntryStatusChange(regId, status, reason)
                }
                setEntryStatus={setEntryStatus}
                dogsLoading={dogsLoading}
                offlineFirstCreate={savesOnDevice}
                agreedToEntryAgreement={agreedToEntryAgreement}
                onAgreementChange={setAgreedToEntryAgreement}
                clubWaivers={clubWaivers}
                followClub={followClub}
                juniorDeclaration={{
                  canDeclare: canDeclareJuniorHandler,
                  dogIds: juniorHandlerDogIds,
                  onChange: setJuniorHandlerDog,
                }}
              />
            )}
          </>
        )}
      </RegistrationWizardShell>
    </RegistrationErrorBoundary>
  );
}

// Wrap with RegistrationProvider for RBAC context
export default function RegistrationWizardPage() {
  const { showId } = useParams<{ showId: string }>();
  const { shows } = useShowStore();
  const [runKey, setRunKey] = useState(0);
  const [searchParams, setSearchParams] = useSearchParams();
  const startAnother = () => {
    setSearchParams(buildAddAnotherEntrySearch(searchParams), { replace: true });
    setRunKey(key => key + 1);
  };

  // shows.length === 0 means still loading from replication — let the inner
  // component handle that state. Once shows are populated, verify this one exists.
  const missing = !showId
    ? 'No show selected.'
    : shows.length > 0 && !shows.some(s => s.id === showId)
      ? 'Show not found.'
      : null;
  if (missing) return <ShowMissingNotice message={missing} />;

  // A new key is a fresh wizard: every step's state, the registration and the
  // created-in-session list start over for the next paper form (MYK9-1742).
  return (
    <RegistrationProvider>
      <CreatedInSessionProvider key={runKey}>
        <RegistrationWizardContent onStartAnother={startAnother} />
      </CreatedInSessionProvider>
    </RegistrationProvider>
  );
}
