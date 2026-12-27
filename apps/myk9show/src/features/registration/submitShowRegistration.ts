import type { ArmbandAssignment } from '@/components/shows/RegistrationWorkflow/ConfirmationStep.types';
import {
  parseJuniorHandlerFee,
  type ShowFeeInfo,
} from '@/components/shows/RegistrationWorkflow/PaymentStep/utils';
import { claimNextArmband } from '@/services/database/armbands';
import {
  submitShowEntries,
  type EntrySubmissionOutcome,
  type EntrySubmissionSource,
} from '@/services/database/entries';
import { createShowRegistration } from '@/services/database/show-registrations';
import { joinPaperWaitlists } from './joinPaperWaitlist';
import { leaveWaitlistOnceEntered } from './leaveWaitlistOnceEntered';
import {
  assertMayRecordDeskPayment,
  deskPaymentRecordsMoney,
  assertReceivedMethodChosen,
  groupPaymentNote,
  receivedPaymentDate,
  receivedPaymentReference,
  secretaryReceivedMethod,
} from './secretaryReceivedPayment';
import { paymentDetailsForMethod } from './paymentDetailsForMethod';
import type {
  ClassSelectionData,
  HandlerInfo,
  PaymentDetails,
  PaymentMethod,
} from '@/types/show-registration-types';
import { registrationToEntries } from '@/utils/registrationToEntries';
import type { SelectedDogsOwnerResult } from './selectedDogsOwner';

interface ClassLike {
  id: string;
  entryFee?: number | undefined;
}

export interface ArmbandAssignmentFailure {
  dogId: string;
  error: string;
}

export interface ShowRegistrationSubmissionResult {
  aborted: false;
  registrationNumber?: string | undefined;
  dbRegistrationId: string;
  armbandAssignments: ArmbandAssignment[];
  /**
   * Dogs whose armband claim or replicated armband sync failed. The entries
   * themselves are already submitted at this point, so callers must surface
   * these to the user — a silently missing armband means no ring number on show day.
   */
  armbandFailures: ArmbandAssignmentFailure[];
  /** Entries whose dog may still be on that class's waitlist, because removing it failed. */
  waitlistNotCleared?: number | undefined;
  /** Present when capacity changed at least one requested selection's normal created outcome. */
  entryOutcomes?: EntrySubmissionOutcome[] | undefined;
  /**
   * Every `created` outcome, present on ordinary submissions too. Unlike
   * `entryOutcomes` (whose presence means "something unusual happened" to the
   * receipt's summary, totals and notices), this is read only by the Receipt
   * step's entry-blank downloads. (MYK9-1518)
   */
  createdEntryOutcomes?: EntrySubmissionOutcome[] | undefined;
}

export interface AbortedShowRegistrationSubmissionResult {
  aborted: true;
}

export type SubmitShowRegistrationResult =
  ShowRegistrationSubmissionResult | AbortedShowRegistrationSubmissionResult;

interface SubmitShowRegistrationDeps {
  submitRegistration: (registrationId: string, paymentDetails?: PaymentDetails) => Promise<void>;
  createShowRegistration: typeof createShowRegistration;
  submitShowEntries: typeof submitShowEntries;
  joinPaperWaitlists: typeof joinPaperWaitlists;
  leaveWaitlistOnceEntered: typeof leaveWaitlistOnceEntered;
  claimNextArmband: typeof claimNextArmband;
  createSubmissionId: () => string;
}

export interface SubmitShowRegistrationParams {
  showId: string;
  userId: string;
  registrationId: string;
  ownerResolution: SelectedDogsOwnerResult;
  paymentMethod?: PaymentMethod | undefined;
  paymentDetails?: PaymentDetails | undefined;
  classSelections: ClassSelectionData[];
  handlerAssignments: Record<string, HandlerInfo>;
  classes: ClassLike[];
  showFeeInfo: ShowFeeInfo;
  submissionSource: EntrySubmissionSource;
  /**
   * Whether the submitting user may assign armbands. Armband assignment is a
   * staff-only action (the `assign_armband` RPC rejects everyone else with
   * P0001). Exhibitor self-entries leave armbands unassigned for the secretary
   * to set later, so the doomed RPC call must be skipped — otherwise every
   * self-entry fires a guaranteed 400. Defaults to true for staff callers.
   */
  canAssignArmbands?: boolean | undefined;
  /**
   * MYK9-2656: whether the caller may record money on this show (the wizard's
   * `canRecordDeskPayment`). Fails closed: a fee-bearing desk payment needs a
   * resolved `true`; `false` or omitted refuses it before any write.
   */
  canRecordDeskPayment?: boolean | undefined;
  isActive?: (() => boolean) | undefined;
  deps: Pick<SubmitShowRegistrationDeps, 'submitRegistration'> &
    Partial<SubmitShowRegistrationDeps>;
}

const DEFAULT_DEPS: Omit<SubmitShowRegistrationDeps, 'submitRegistration'> = {
  createShowRegistration,
  submitShowEntries,
  joinPaperWaitlists,
  leaveWaitlistOnceEntered,
  claimNextArmband,
  createSubmissionId: () => crypto.randomUUID(),
};

function isStillActive(isActive: (() => boolean) | undefined): boolean {
  return isActive ? isActive() : true;
}

export async function submitShowRegistration({
  showId,
  registrationId,
  ownerResolution,
  paymentMethod,
  paymentDetails,
  classSelections,
  handlerAssignments,
  classes,
  showFeeInfo,
  submissionSource,
  canAssignArmbands = true,
  canRecordDeskPayment,
  isActive,
  deps,
}: SubmitShowRegistrationParams): Promise<SubmitShowRegistrationResult> {
  const resolvedDeps: SubmitShowRegistrationDeps = { ...DEFAULT_DEPS, ...deps };

  if (!paymentMethod) {
    throw new Error('Payment method is required to submit show registration');
  }

  // MYK9-2931: staff may save an entry to be paid by card; it is filed pending, and the card
  // is taken afterwards through a payment link. An exhibitor's card goes through the cart.
  if (paymentMethod === 'credit_card' && submissionSource !== 'organizer') {
    throw new Error('Invariant: submitShowRegistration called with credit_card payment method');
  }

  // MYK9-878: the secretary's explicit choice, honoured only where the show has a
  // junior tier. The server re-checks who is asking and never takes this as age.
  const chargeJuniorFee =
    paymentDetails?.chargeJuniorFee === true && parseJuniorHandlerFee(showFeeInfo) !== null;
  const entryInputs = registrationToEntries(
    showId,
    classSelections,
    handlerAssignments,
    classes,
    showFeeInfo,
    chargeJuniorFee
  );
  // MYK9-3666: a class staff put on the waitlist costs nothing until a spot is offered, and is
  // never sent with the entries, where a spot opening meanwhile would make it a paid one.
  const waitlistInputs =
    submissionSource === 'organizer' ? entryInputs.filter(entry => entry.joinWaitlist) : [];
  // The server takes the lines in order. Those she chose to enter over the limit go last, as the
  // class step counted them, so one never uses up another dog's ordinary spot.
  const payableInputs = entryInputs
    .filter(entry => !waitlistInputs.includes(entry))
    .sort((a, b) => Number(a.overEntryLimit ?? false) - Number(b.overEntryLimit ?? false));
  const feesDue = payableInputs.map(entry => entry.registrationData.entryFee ?? 0);
  const feeTotal = feesDue.reduce((sum, fee) => sum + fee, 0);
  // MYK9-2149: "Use the money already on this form (take nothing now)". Nothing changed
  // hands, so no payment and no method are sent (cash or check would be stamped on a
  // settled entry as "Paid by cash" or "Paid by check"): the server settles what the
  // form's money covers, and anything still owed is recorded on the entry form after.
  const useFormMoney = paymentMethod === 'form_money';
  // MYK9-677: money a secretary says was already received is recorded as cash
  // or check (entries, enrollment and ledger alike), so it must name one
  // before anything is written.
  if (!useFormMoney) {
    // MYK9-2656: before the registration submit and the enrollment, so a refusal writes nothing.
    assertMayRecordDeskPayment(
      deskPaymentRecordsMoney(paymentMethod, paymentDetails),
      feesDue,
      canRecordDeskPayment
    );
    assertReceivedMethodChosen(paymentMethod, paymentDetails, feeTotal);
  }
  const receivedMethod =
    feeTotal > 0 && !useFormMoney ? secretaryReceivedMethod(paymentMethod, paymentDetails) : null;
  // MYK9-2931: a staff card entry is saved unpaid with NO method: `credit_card` is the wizard's
  // choice, not a stored method (entries_payment_method_check refuses it), and `online` is set
  // by the Stripe webhook only once the card is actually charged (stripe-payment-link).
  const submitMethod: PaymentMethod | null =
    useFormMoney || paymentMethod === 'credit_card' ? null : (receivedMethod ?? paymentMethod);

  await resolvedDeps.submitRegistration(registrationId, paymentDetails);
  if (!isStillActive(isActive)) return { aborted: true };

  const enrollment = await ensureEnrollment({
    showId,
    ownerResolution,
    deps: resolvedDeps,
  });
  if (!isStillActive(isActive)) return { aborted: true };

  let armbandAssignments: ArmbandAssignment[] = [];
  let armbandFailures: ArmbandAssignmentFailure[] = [];
  let submissionOutcomes: EntrySubmissionOutcome[] | undefined;
  let waitlistNotCleared = 0;

  if (payableInputs.length > 0) {
    const rpcResult = await resolvedDeps.submitShowEntries({
      showId,
      registrationId: enrollment.dbRegistrationId,
      entries: payableInputs.map(entry => ({
        dogId: entry.dogId,
        classId: entry.classId,
        handlerId: entry.registrationData.handlerId,
        handlerName: entry.registrationData.handler || null,
        paymentMethod: submitMethod,
        clientFeeCents: Math.round((entry.registrationData.entryFee ?? 0) * 100),
        ...(chargeJuniorFee ? { juniorFeeOverride: true } : {}),
        // MYK9-3666: staff chose to enter this dog although the class is full.
        ...(entry.overEntryLimit && submissionSource === 'organizer'
          ? { overEntryLimit: true }
          : {}),
      })),
      submissionId: resolvedDeps.createSubmissionId(),
      paymentMethod: submitMethod,
      submissionSource,
      // MYK9-677: money already received is recorded by the RPC in the same
      // transaction as the entries, so there is no window in which entries
      // exist without it and nothing for a retry to settle.
      ...(receivedMethod
        ? {
            payment: {
              method: receivedMethod,
              receivedOn: receivedPaymentDate(paymentMethod, paymentDetails),
              reference: receivedPaymentReference(paymentMethod, paymentDetails),
              // MYK9-3140: each club or group payment keeps its own batch reference.
              note: groupPaymentNote(paymentMethod, paymentDetails),
            },
          }
        : {}),
    });
    // Even when she has left the page: the entry is there either way.
    if (submissionSource === 'organizer') {
      waitlistNotCleared = await resolvedDeps.leaveWaitlistOnceEntered(rpcResult.outcomes);
    }
    if (!isStillActive(isActive)) return { aborted: true };

    submissionOutcomes = rpcResult.outcomes;
    const createdAny = rpcResult.outcomes.some(outcome => outcome.outcome === 'created');

    // MYK9-1634: the RPC already set the form's total and payment status in the
    // same transaction as the entries. All that is left is the payment details a
    // secretary typed (reference, check number, date, notes); an exhibitor's own
    // submit has none to write.
    if (createdAny && submissionSource !== 'self_service' && paymentDetails) {
      await recordEnrollmentPaymentDetails({
        showId,
        ownerResolution,
        // MYK9-2149: only the details the final payment choice uses.
        paymentDetails: paymentDetailsForMethod(paymentMethod, paymentDetails),
        deps: resolvedDeps,
      });
      if (!isStillActive(isActive)) return { aborted: true };
    }

    // Only staff may claim armbands; exhibitor self-entries skip this so the
    // staff-only assign_armband RPC isn't called (and rejected) on every submit.
    if (canAssignArmbands) {
      ({ assignments: armbandAssignments, failures: armbandFailures } =
        await assignArmbandsForEntries({
          showId,
          dogIds: rpcResult.entries.map(entry => entry.dogId),
          submittedEntries: rpcResult.entries,
          deps: resolvedDeps,
        }));
      if (!isStillActive(isActive)) return { aborted: true };
    }
  }

  if (waitlistInputs.length > 0) {
    const waitlisted = await resolvedDeps.joinPaperWaitlists(waitlistInputs);
    if (!isStillActive(isActive)) return { aborted: true };
    submissionOutcomes = [...(submissionOutcomes ?? []), ...waitlisted];
  }

  // The confirmation and receipts total the committed `fee_cents` of the outcomes
  // when they are present, and the wizard's live total (normal fees) when not. So
  // the outcomes must survive whenever the committed fee can differ from that live
  // total: a junior-fee override (the live total never knows the junior fee), or any
  // entry the server committed at a fee other than the one quoted. (MYK9-878)
  const quotedCents = new Map(
    entryInputs.map(entry => [
      `${entry.dogId}:${entry.classId}`,
      Math.round((entry.registrationData.entryFee ?? 0) * 100),
    ])
  );
  const committedFeeDiffers = (submissionOutcomes ?? []).some(
    outcome =>
      outcome.outcome === 'created' &&
      outcome.feeCents !== quotedCents.get(`${outcome.dogId}:${outcome.classId}`)
  );
  const surfacedOutcomes =
    chargeJuniorFee ||
    committedFeeDiffers ||
    submissionOutcomes?.some(outcome => outcome.outcome !== 'created' || outcome.capacityOverride)
      ? submissionOutcomes
      : undefined;

  const createdEntryOutcomes = (submissionOutcomes ?? []).filter(
    outcome => outcome.outcome === 'created'
  );

  return {
    aborted: false,
    registrationNumber: enrollment.registrationNumber,
    dbRegistrationId: enrollment.dbRegistrationId,
    armbandAssignments,
    armbandFailures,
    ...(waitlistNotCleared > 0 ? { waitlistNotCleared } : {}),
    ...(surfacedOutcomes ? { entryOutcomes: surfacedOutcomes } : {}),
    ...(createdEntryOutcomes.length > 0 ? { createdEntryOutcomes } : {}),
  };
}

async function ensureEnrollment({
  showId,
  ownerResolution,
  deps,
}: {
  showId: string;
  ownerResolution: SelectedDogsOwnerResult;
  deps: SubmitShowRegistrationDeps;
}): Promise<{ registrationNumber?: string | undefined; dbRegistrationId: string }> {
  assertResolvedEnrollmentOwner(ownerResolution);

  const result = await deps.createShowRegistration(showId, ownerResolution.ownerId);

  // Every downstream write hangs off the enrollment id: no id means no entries,
  // no payment, no armbands. Swallowing the failure here reported a successful
  // registration, cleared the exhibitor's cart, and created nothing (MYK9-302).
  // The sibling recordEnrollmentPayment has always thrown; this must too.
  if (result.error) {
    throw result.error;
  }
  if (!result.data?.id) {
    // createShowRegistration can also return { data: null, error: null } when
    // the unique-violation race path re-reads the concurrent row and finds none.
    throw new Error(
      'Enrollment could not be created for this show, so no entries were submitted. Please try again.'
    );
  }

  return {
    registrationNumber: result.data.confirmationNumber,
    dbRegistrationId: result.data.id,
  };
}

async function recordEnrollmentPaymentDetails({
  showId,
  ownerResolution,
  paymentDetails,
  deps,
}: {
  showId: string;
  ownerResolution: SelectedDogsOwnerResult;
  paymentDetails: PaymentDetails;
  deps: SubmitShowRegistrationDeps;
}): Promise<void> {
  assertResolvedEnrollmentOwner(ownerResolution);

  const result = await deps.createShowRegistration(showId, ownerResolution.ownerId, paymentDetails);

  if (result.error) {
    throw result.error;
  }
}

function assertResolvedEnrollmentOwner(
  ownerResolution: SelectedDogsOwnerResult
): asserts ownerResolution is Extract<SelectedDogsOwnerResult, { ok: true }> {
  if (!ownerResolution.ok) {
    throw new Error(
      'Internal: payment submit reached with unresolved enrollment owner. ' +
        'Selected dogs span multiple owners or have no owner set.'
    );
  }
}

async function assignArmbandsForEntries({
  showId,
  dogIds,
  submittedEntries,
  deps,
}: {
  showId: string;
  dogIds: string[];
  submittedEntries: Array<{ entryId: string; dogId: string }>;
  deps: SubmitShowRegistrationDeps;
}): Promise<{ assignments: ArmbandAssignment[]; failures: ArmbandAssignmentFailure[] }> {
  const uniqueDogIds = [...new Set(dogIds)];
  const failures: ArmbandAssignmentFailure[] = [];
  const entryIdsByDog = new Map<string, string[]>();
  submittedEntries.forEach(({ entryId, dogId }) => {
    const entryIds = entryIdsByDog.get(dogId) ?? [];
    entryIds.push(entryId);
    entryIdsByDog.set(dogId, entryIds);
  });

  // Entries are already submitted, so an armband failure must not throw and
  // unwind the submission — but it must not vanish either. Collect failures
  // per dog so the caller can tell the user which dogs need manual armbands.
  const claimResults = await Promise.allSettled(
    uniqueDogIds.map(async dogId => {
      const { armband, error } = await deps.claimNextArmband(showId, dogId, {
        entryIds: entryIdsByDog.get(dogId) ?? [],
      });
      if (armband) return { dogId, armband };
      if (error) throw error;
      return null;
    })
  );
  const armbandAssignments: ArmbandAssignment[] = [];
  claimResults.forEach((result, index) => {
    const dogId = uniqueDogIds[index]!;
    if (result.status === 'fulfilled') {
      if (result.value) armbandAssignments.push(result.value);
    } else {
      failures.push({ dogId, error: toErrorMessage(result.reason) });
    }
  });

  return { assignments: armbandAssignments, failures };
}

function toErrorMessage(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}
