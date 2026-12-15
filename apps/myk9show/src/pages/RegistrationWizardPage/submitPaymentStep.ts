/**
 * Payment-step submission orchestration for the registration wizard.
 *
 * This is the body of `handleNext` that runs once the user is on the payment
 * step with a live registration. It forks on payment method:
 *
 *  - `credit_card`, or an exhibitor's waitlist-only selection ("Join waitlist",
 *    whatever the picker held, MYK9-2685) → fill the cart and run its checkout,
 *    which opens Stripe or files wait-list requests (MYK9-1964). Card checkout
 *    is exhibitor-self-service ONLY; on-behalf modes are rejected here (the UI
 *    already hides the option — this guards loaded drafts and any other bypass).
 *  - everything else → submit through `submitShowRegistration`, surface armband
 *    failures, sync, and advance to the confirmation step.
 *
 * Extracted from the page so the orchestration is isolated from JSX. The submit
 * functions are imported (not injected) so existing module mocks still apply.
 */

import { notifications } from '@/lib/notifications';
import { PAGE_SCOPED_TOAST_ID_PREFIX } from '@/components/layout/toastScope';
import {
  entrySubmitErrorMessage,
  isWaitlistSpotOpened,
  PlainEntryError,
  type EntrySubmitPath,
} from '@/features/registration/entrySubmitErrorCopy';
import { submitDrawEntryIfRequired } from './submitDrawEntry';
import { saveExhibitorNoteDraft } from '@/features/exhibitor-notes/exhibitorNoteDraftStore';
import { submitShowRegistration } from '@/features/registration/submitShowRegistration';
import {
  startWizardCardCheckout,
  submitRegistrationCartCheckout,
} from '@/features/registration/registrationCartCheckout';
import { submitOfflineLateEntry } from '@/features/registration/submitOfflineLateEntry';
import type { SubmitShowRegistrationParams } from '@/features/registration/submitShowRegistration';
import type { SelectedDogsOwnerResult } from '@/features/registration/selectedDogsOwner';
import type { ArmbandAssignment } from '@/components/shows/RegistrationWorkflow/ConfirmationStep.types';
import type { WorkflowMode } from '@/components/shows/RegistrationWorkflow/RegistrationWorkflow.types';
import type {
  ClassSelectionData,
  HandlerInfo,
  PaymentMethod,
  PaymentDetails,
  PaymentStatus,
  ShowRegistration,
} from '@/types/show-registration-types';
import type { EntrySubmissionOutcome } from '@/services/database/entries';
import type { HandledDraftClass } from '@/hooks/pruneFiledDogsFromDraft';
import type {
  CartWithDetails,
  CheckoutResult,
  EnsureCartResult,
  NewCartItem,
} from '@/store/cartStore';
import { STAFF_ONLY_PAYMENT_METHODS } from '@/components/shows/RegistrationWorkflow/PaymentStep/utils';
import { getEntrySubmitBlocker } from './entryCloseGuard';
import { assertStaffCardSubmittable } from './staffCardSubmitGuard';
import type { StaffCardRequest } from './staffCardHandoff';
import { fetchDeskFormDueCents, type DeskFormOutcome } from '@/features/registration/deskFormDue';
import { sendSubmittedEntryEmail, submittedEntryIdsToEmail } from './sendSubmittedEntryEmail';
import { targetsForTables } from '@/providers/showScopeTargets';
import type { UploadSyncTarget } from '@/providers/ringsideUploadSyncTargets';

/** Subset of the cart store actions the checkout handoff needs. */
export interface PaymentStepCartDeps {
  clearCart: () => Promise<boolean>;
  ensureCart: (showId: string, exhibitorId: string) => Promise<EnsureCartResult>;
  addItem: (item: NewCartItem) => Promise<boolean>;
  abandonCart: () => Promise<boolean>;
  /** MYK9-1964: what card checkout reads and runs once the cart is filled. */
  getCart: () => CartWithDetails | null;
  checkoutWithWaitlist: (
    exhibitorId: string,
    waitlistCartItemIds: Set<string>
  ) => Promise<CheckoutResult | null>;
  removeItem: (itemId: string) => Promise<boolean>;
}

/** Per-show fee inputs shared by both submission paths. */
export interface PaymentStepShowFeeInfo {
  preEntryFee: string;
  dayOfShowFee?: string | undefined;
  startDate: string;
  entryOpenDate?: string | undefined;
  entryCloseDate?: string | undefined;
  /** Stored `HH:MM` entry window times; absent means the whole-day defaults. */
  entryOpenTime?: string | undefined;
  entryCloseTime?: string | undefined;
  /** The show's status, so a closed-out show refuses a staff entry at submit (MYK9-2622). */
  status?: string | undefined;
  entryWindowTimezone?: string | undefined;
  juniorHandlerFee?: string | undefined;
}

export interface SubmitPaymentStepContext {
  // Identity / submission inputs
  showId: string;
  userId: string;
  registrationId: string;
  /** The registration's status before submission, restored on failure. */
  previousStatus: ShowRegistration['status'];
  isLateEntryMode: boolean;
  currentWorkflowMode: WorkflowMode;
  paymentMethod: PaymentMethod | undefined;
  /**
   * MYK9-2685: the exhibitor's selection is wait-list requests only ("Join waitlist"). It goes
   * through the cart checkout with no payment method, whatever the picker held; a class that has
   * room by now stops it before anything is filed, and she stays on this step.
   */
  waitlistOnly?: boolean | undefined;
  /**
   * MYK9-3064: records the exhibitor's club waiver ticks; throws a worded `PlainEntryError`.
   * Runs before anything is filed or paid, so the entries check and the card checkout find them.
   */
  recordWaiverAcceptances?: (() => Promise<void>) | undefined;
  /** MYK9-3111: follows the hosting club when the pre-ticked box is still ticked. Never throws. */
  followHostingClub?: (() => Promise<void>) | undefined;
  /** MYK9-3064: reload the show's waiver list after a refusal; ticks for unchanged versions stay. */
  refreshWaivers?: (() => void) | undefined;
  /** MYK9-3045: random-draw show; each dog and class is a draw request, nothing charged. */
  drawEntry?: boolean | undefined;
  /** The dogs still selected; `waitlistOnly` is decided over these alone. */
  selectedDogIds?: ReadonlySet<string> | undefined;
  /** MYK9-2685: re-read class availability, so a class that opened shows its price. */
  refreshCapacity?: (() => void) | undefined;
  paymentStatus: PaymentStatus;
  paymentDetails: PaymentDetails;
  ownerResolution: SelectedDogsOwnerResult;
  exhibitorProfileId: string;
  classSelections: ClassSelectionData[];
  handlerAssignments: Record<string, HandlerInfo>;
  classes: SubmitShowRegistrationParams['classes'];
  canAssignArmbands: boolean;
  /** MYK9-2656: whether the caller may record money; `false` refuses a held desk method. */
  canRecordDeskPayment: boolean | undefined;
  showFeeInfo: PaymentStepShowFeeInfo;
  /** MYK9-879: dogs whose handler the exhibitor declared a junior (card checkout). */
  juniorHandlerDogIds: ReadonlySet<string>;
  currentStep: number;

  // Deps
  cart: PaymentStepCartDeps;
  submitRegistration: SubmitShowRegistrationParams['deps']['submitRegistration'];

  // Lifecycle / callbacks
  isMounted: () => boolean;
  setIsSubmitting: (value: boolean) => void;
  setRegistrationNumber: (value: string | undefined) => void;
  setArmbandAssignments: (value: ArmbandAssignment[]) => void;
  setEntryOutcomes: (value: EntrySubmissionOutcome[]) => void;
  setCreatedEntryOutcomes: (value: EntrySubmissionOutcome[]) => void;
  /** MYK9-2149: the Payment step confirmed the form held money before this submission. */
  deskFormHeldBeforeSubmit?: boolean | undefined;
  /** MYK9-2149: what a form that held money still owes after this submission. */
  setDeskFormOutcome?: ((value: DeskFormOutcome | null) => void) | undefined;
  /** MYK9-2931: hands a staff card entry to the receipt's card panel (null for anything else). */
  setStaffCardRequest?: ((value: StaffCardRequest | null) => void) | undefined;
  markStepComplete: (stepIndex: number) => void;
  setCurrentStep: (updater: (prev: number) => number) => void;
  updateShowRegistration: (
    registrationId: string,
    updates: { status: ShowRegistration['status'] }
  ) => void;
  /** No targets: the provider's untargeted pass. Targets: upload, then pull those scopes. */
  triggerSync: (targets?: UploadSyncTarget[]) => void;
  /** Refresh the exhibitor's account-today-entries cache after their own online filing. */
  invalidateOwnTodayEntries: () => void;
  navigate: (path: string) => void;
  discardDraftsWithoutFinalSave: (handledClasses: HandledDraftClass[]) => void;
}

/**
 * MYK9-2149 (inform only): an entry was added to a form the Payment step confirmed held money.
 * Read what the form still owes now, so the receipt can say so and link to the entry form. A
 * failed read says it could not be read, never "covered". Only when an entry was created: a
 * submission that was all waitlisted or denied added nothing. Read-only.
 */
async function readDeskFormOutcome(
  ctx: SubmitPaymentStepContext,
  formId: string
): Promise<DeskFormOutcome | null> {
  // The form held money before submit, or the secretary used it: either way she is told the
  // balance, whatever this read finds.
  if (ctx.deskFormHeldBeforeSubmit !== true && ctx.paymentMethod !== 'form_money') return null;
  if (!ctx.ownerResolution.ok) return { formId, owedCents: null };
  try {
    const due = await fetchDeskFormDueCents(ctx.showId, ctx.ownerResolution.ownerId);
    return { formId, owedCents: Math.max(0, due) };
  } catch (error) {
    console.error('Reading what the entry form still owes failed:', error);
    return { formId, owedCents: null };
  }
}

function buildOfflineLateEntryRegistrationNumber(entryIds: string[]): string {
  const token = entryIds[0]
    ?.replace(/[^a-z0-9]/gi, '')
    .slice(0, 8)
    .toUpperCase();
  return token ? `LOCAL-${token}` : 'LOCAL-PENDING';
}

function handledClasses(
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

/**
 * MYK9-2685: an exhibitor's "Join waitlist" goes through the cart checkout, whatever the picker
 * held: it files each line through `add_to_waitlist` and asks for no payment method.
 */
/**
 * MYK9-3010: the cart is the signed-in exhibitor's own. A staff desk entry is filed for someone
 * else, so submitting it must leave whatever staff hold in their personal cart untouched.
 */
/**
 * MYK9-3111: the pre-ticked "Follow this club" box is honoured only once her entry went through
 * (filed, wait-listed, requested in the draw, or handed to checkout), and never waited on: it is a
 * nicety that must not slow or fail an entry (Codex PR 5313). The hook swallows its own errors.
 */
function followAfterEntry(ctx: SubmitPaymentStepContext): void {
  if (ctx.currentWorkflowMode === 'exhibitor') void ctx.followHostingClub?.();
}

async function clearOwnCartAfterSubmit(
  ctx: Pick<SubmitPaymentStepContext, 'currentWorkflowMode' | 'cart'>
): Promise<void> {
  if (ctx.currentWorkflowMode !== 'exhibitor') return;
  await ctx.cart.clearCart();
}

const isExhibitorDrawEntry = (ctx: SubmitPaymentStepContext) =>
  ctx.drawEntry === true && ctx.currentWorkflowMode === 'exhibitor';

function isExhibitorWaitlistOnly(ctx: SubmitPaymentStepContext): boolean {
  return ctx.waitlistOnly === true && ctx.currentWorkflowMode === 'exhibitor';
}

/**
 * The selections of the dogs still selected. `waitlistOnly` is decided over those dogs alone, so
 * a deselected dog's leftover classes must not ride along to the wait list.
 */
function selectionsOfSelectedDogs(ctx: SubmitPaymentStepContext): ClassSelectionData[] {
  if (!ctx.selectedDogIds) return ctx.classSelections;
  const selected = ctx.selectedDogIds;
  return ctx.classSelections.filter(selection => selected.has(selection.dogId));
}

/** Which fixed sentence a failure falls back to (MYK9-1823). */
function submitPath(ctx: SubmitPaymentStepContext): EntrySubmitPath {
  if (isExhibitorDrawEntry(ctx)) return 'drawRequest';
  if (isExhibitorWaitlistOnly(ctx)) return 'waitlistJoin';
  if (ctx.paymentMethod === 'credit_card' && ctx.currentWorkflowMode === 'exhibitor') {
    return 'cardCheckout';
  }
  return ctx.currentWorkflowMode === 'exhibitor' ? 'exhibitorSubmit' : 'organizerSubmit';
}

/**
 * Resolves true only when the page is handing off to Stripe: the caller keeps
 * its in-flight latch held, because a second press while Stripe's page loads
 * would refill (and so retire) the cart that page is about to charge.
 */
export async function submitPaymentStep(ctx: SubmitPaymentStepContext): Promise<boolean> {
  ctx.setIsSubmitting(true);
  let leavingForStripe = false;
  try {
    const entryWindowBlocker = getEntrySubmitBlocker({
      startDate: ctx.showFeeInfo.startDate,
      entryOpenDate: ctx.showFeeInfo.entryOpenDate,
      entryCloseDate: ctx.showFeeInfo.entryCloseDate,
      entryOpenTime: ctx.showFeeInfo.entryOpenTime,
      entryCloseTime: ctx.showFeeInfo.entryCloseTime,
      entryWindowTimezone: ctx.showFeeInfo.entryWindowTimezone,
      showStatus: ctx.showFeeInfo.status,
      isLateEntryMode: ctx.isLateEntryMode,
      workflowMode: ctx.currentWorkflowMode,
    });
    if (entryWindowBlocker) {
      throw new PlainEntryError(entryWindowBlocker);
    }

    // MYK9-2930: the desk methods belong to the staff wizard; the exhibitor page never submits one.
    if (
      ctx.currentWorkflowMode === 'exhibitor' &&
      ctx.paymentMethod &&
      STAFF_ONLY_PAYMENT_METHODS.has(ctx.paymentMethod)
    ) {
      throw new PlainEntryError('Choose how you will pay for this entry, then submit again.');
    }
    if (ctx.currentWorkflowMode === 'exhibitor') await ctx.recordWaiverAcceptances?.();
    if (ctx.currentWorkflowMode === 'exhibitor')
      await saveExhibitorNoteDraft(ctx.userId, ctx.showId);
    if (await submitDrawEntryIfRequired(ctx, selectionsOfSelectedDogs(ctx))) {
      followAfterEntry(ctx);
      return false;
    }
    const waitlistJoin = isExhibitorWaitlistOnly(ctx);
    // MYK9-2931: staff take a card on the owner's behalf through a payment link for the saved
    // entries (the confirmation step opens it), never through the cart: Stripe cart checkout
    // runs under the logged-in user, and exhibitorProfileId here is the ORGANIZER's profile.
    if (ctx.paymentMethod === 'credit_card' && ctx.currentWorkflowMode !== 'exhibitor') {
      assertStaffCardSubmittable({
        isLateEntryMode: ctx.isLateEntryMode,
        classEntryCount: selectionsOfSelectedDogs(ctx).reduce(
          (sum, s) => sum + s.selectedClasses.length,
          0
        ),
      });
    }
    if (
      (ctx.paymentMethod === 'credit_card' && ctx.currentWorkflowMode === 'exhibitor') ||
      waitlistJoin
    ) {
      const classSelections = selectionsOfSelectedDogs(ctx);
      const handoff = await submitRegistrationCartCheckout({
        showId: ctx.showId,
        ownerResolution: ctx.ownerResolution,
        exhibitorProfileId: ctx.exhibitorProfileId,
        classSelections,
        handlerAssignments: ctx.handlerAssignments,
        classes: ctx.classes,
        showFeeInfo: ctx.showFeeInfo,
        juniorHandlerDogIds: ctx.juniorHandlerDogIds,
        deps: {
          clearCart: ctx.cart.clearCart,
          ensureCart: ctx.cart.ensureCart,
          addItem: ctx.cart.addItem,
          abandonCart: ctx.cart.abandonCart,
          startCheckout: filled =>
            startWizardCardCheckout({
              showId: ctx.showId,
              exhibitorProfileId: ctx.exhibitorProfileId,
              getCart: ctx.cart.getCart,
              filled,
              checkoutWithWaitlist: ctx.cart.checkoutWithWaitlist,
              removeItem: ctx.cart.removeItem,
              nothingPayableExpected: waitlistJoin,
            }),
          navigate: path => ctx.navigate(path),
        },
      });
      if (handoff.kind === 'reviewOnCart') {
        // A global toast, shown over /cart, where the re-priced or reconciled
        // entry now is (the wizard is already navigating away).
        notifications.warning(handoff.message);
      }
      if (handoff.kind === 'navigated') {
        // Every line was filed to a wait list (the success page lists them), so the draft is
        // done: retire it, as the other filing paths do, and refresh her entries and waitlists.
        ctx.invalidateOwnTodayEntries();
        ctx.discardDraftsWithoutFinalSave(handledClasses(classSelections));
      }
      leavingForStripe = handoff.kind === 'redirecting';
      followAfterEntry(ctx);
      return leavingForStripe;
    }

    if (ctx.isLateEntryMode && ctx.currentWorkflowMode !== 'exhibitor') {
      const offlineResult = await submitOfflineLateEntry({
        showId: ctx.showId,
        classSelections: selectionsOfSelectedDogs(ctx),
        handlerAssignments: ctx.handlerAssignments,
        classes: ctx.classes,
        paymentMethod: ctx.paymentMethod,
        paymentStatus: ctx.paymentStatus,
        paymentDetails: ctx.paymentDetails,
        showFeeInfo: ctx.showFeeInfo,
        canRecordDeskPayment: ctx.canRecordDeskPayment,
      });

      if (offlineResult.armbandAssignments.length > 0) {
        ctx.setArmbandAssignments(offlineResult.armbandAssignments);
      }
      ctx.setEntryOutcomes(offlineResult.entryOutcomes);
      ctx.setCreatedEntryOutcomes([]);
      ctx.discardDraftsWithoutFinalSave(
        handledClasses(selectionsOfSelectedDogs(ctx), offlineResult.entryOutcomes)
      );
      ctx.setRegistrationNumber(buildOfflineLateEntryRegistrationNumber(offlineResult.entryIds));
      await clearOwnCartAfterSubmit(ctx);
      // MYK9-1930: upload the entry and pull this show's entries back in the same pass. The
      // server gives the entry its form on that upload, and the untargeted pass never downloads
      // a show's entries, so without this the device keeps the formless copy.
      const { targets } = await targetsForTables(
        ctx.showId,
        new Set<UploadSyncTarget['name']>(['entries'])
      );
      ctx.triggerSync(targets);
      ctx.markStepComplete(ctx.currentStep);
      ctx.setCurrentStep(prev => prev + 1);
      return false;
    }

    // Update local Zustand state to reflect submission in progress
    const submissionResult = await submitShowRegistration({
      showId: ctx.showId,
      userId: ctx.userId,
      registrationId: ctx.registrationId,
      ownerResolution: ctx.ownerResolution,
      paymentMethod: ctx.paymentMethod,
      paymentDetails: ctx.paymentDetails,
      classSelections: selectionsOfSelectedDogs(ctx),
      handlerAssignments: ctx.handlerAssignments,
      classes: ctx.classes,
      canAssignArmbands: ctx.canAssignArmbands,
      canRecordDeskPayment: ctx.canRecordDeskPayment,
      showFeeInfo: ctx.showFeeInfo,
      submissionSource: ctx.currentWorkflowMode === 'exhibitor' ? 'self_service' : 'organizer',
      isActive: () => ctx.isMounted(),
      deps: {
        submitRegistration: ctx.submitRegistration,
      },
    });
    if (submissionResult.aborted) return false;
    const staffCard =
      ctx.paymentMethod === 'credit_card' && ctx.currentWorkflowMode !== 'exhibitor';
    const emailEntryIds = submittedEntryIdsToEmail(submissionResult);
    // MYK9-2931: a staff card entry is not "received" until the card is charged; Stripe's page
    // emails the receipt to the address the secretary types there.
    if (emailEntryIds.length > 0 && !staffCard) {
      void sendSubmittedEntryEmail(
        submissionResult.dbRegistrationId,
        emailEntryIds,
        ctx.currentWorkflowMode
      );
    }
    if (ctx.currentWorkflowMode === 'exhibitor') ctx.invalidateOwnTodayEntries();
    ctx.setRegistrationNumber(submissionResult.registrationNumber);
    ctx.setDeskFormOutcome?.(
      (submissionResult.createdEntryOutcomes?.length ?? 0) > 0
        ? await readDeskFormOutcome(ctx, submissionResult.dbRegistrationId)
        : null
    );
    ctx.setEntryOutcomes(submissionResult.entryOutcomes ?? []);
    ctx.setCreatedEntryOutcomes(submissionResult.createdEntryOutcomes ?? []);
    ctx.discardDraftsWithoutFinalSave(
      handledClasses(selectionsOfSelectedDogs(ctx), submissionResult.entryOutcomes)
    );
    if (submissionResult.armbandAssignments.length > 0) {
      ctx.setArmbandAssignments(submissionResult.armbandAssignments);
    }
    if (submissionResult.armbandFailures.length > 0) {
      // Entries are submitted; only the armband writes failed. Warn loudly
      // so the secretary assigns these manually instead of discovering
      // missing ring numbers on show day. The wizard auto-advances to the
      // confirmation step, so the toast must persist until dismissed.
      const count = submissionResult.armbandFailures.length;
      notifications.error(
        `Entries submitted, but armband assignment failed for ${count} dog${count === 1 ? '' : 's'}. Assign armbands manually from Entries Management.`,
        { duration: Infinity, action: { label: 'Dismiss', onClick: () => {} } }
      );
    }
    await clearOwnCartAfterSubmit(ctx);
    ctx.triggerSync();
    // MYK9-2931: the receipt's card panel takes the card for exactly these entries, at once.
    ctx.setStaffCardRequest?.(
      staffCard && ctx.ownerResolution.ok
        ? {
            formId: submissionResult.dbRegistrationId,
            ownerId: ctx.ownerResolution.ownerId,
            created: submissionResult.createdEntryOutcomes ?? [],
          }
        : null
    );
    followAfterEntry(ctx);
    ctx.markStepComplete(ctx.currentStep);
    ctx.setCurrentStep(prev => prev + 1);
    return false;
  } catch (error) {
    // Roll back local registration status so retry starts from correct state
    ctx.updateShowRegistration(ctx.registrationId, { status: ctx.previousStatus });
    // MYK9-3064: any refusal may be a waiver the page did not show (the entries check, the card
    // checkout, a wait-list request). Reload the list: she stays here, a new or changed waiver
    // asks for its own tick, and ticks for unchanged versions stay (Codex PR 5286).
    if (ctx.currentWorkflowMode === 'exhibitor') ctx.refreshWaivers?.();
    console.error('Registration payment submission failed:', error);
    if (ctx.isMounted() && isWaitlistSpotOpened(error)) {
      // MYK9-2685: nothing was entered. She stays on this step; the re-read shows the class's
      // price and the ways to pay, so claiming the spot (or removing the class) is her choice.
      ctx.refreshCapacity?.();
      // MYK9-2702: about this checkout step only, so it clears when she leaves the page.
      notifications.warning(entrySubmitErrorMessage(error, submitPath(ctx)), {
        id: `${PAGE_SCOPED_TOAST_ID_PREFIX}waitlist-spot-opened`,
        duration: Infinity,
        action: { label: 'Dismiss', onClick: () => {} },
      });
    } else if (ctx.isMounted()) {
      notifications.error(entrySubmitErrorMessage(error, submitPath(ctx)));
    }
    return false;
  } finally {
    if (ctx.isMounted() && !leavingForStripe) {
      ctx.setIsSubmitting(false);
    }
  }
}
