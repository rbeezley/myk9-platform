/**
 * MYK9-3666: the half of a staff submit that works with no internet. The entry is written to this
 * device and uploaded later. `submitPaymentStep` decides nothing about connectivity itself; it asks
 * here.
 */
import { STAFF_CARD_OFFLINE_REASON } from '@/components/shows/RegistrationWorkflow/PaymentStep/usePaymentMethodResolution';
import { hasUnsentDog, serverOutOfReach } from '@/features/registration/entrySaveTarget';
import { PlainEntryError } from '@/features/registration/entrySubmitErrorCopy';
import {
  ENTRY_UNCONFIRMED_MESSAGE,
  serverRefused,
  type StaffEntryAttempt,
} from '@/features/registration/staffEntryAttempt';
import { submitOfflineLateEntry } from '@/features/registration/submitOfflineLateEntry';
import type { PaperWaiverFiling } from '@/features/waivers/queuePaperWaivers';
import { targetsForTables } from '@/providers/showScopeTargets';
import type { UploadSyncTarget } from '@/providers/ringsideUploadSyncTargets';
import { serverUnreachable } from '@/services/database/registrations/serverUnreachable';
import type { ClassSelectionData } from '@/types/show-registration-types';
import { buildDeviceEntryNumber, handledClasses } from './submitPaymentStep.helpers';
import type { SubmitPaymentStepContext } from './submitPaymentStep';

/** How long Save waits for a dog added here to reach the server before keeping the entry here. */
const SEND_DOG_WAIT_MS = 10_000;

export const FORM_MONEY_OFFLINE_MESSAGE =
  'The money already on this form can only be used with an internet connection. Choose another payment, or save again once you are back online.';

export const WAITLIST_OFFLINE_MESSAGE =
  'Joining a waitlist needs an internet connection. Go back to Classes and choose Enter anyway, or save again once you are back online.';

export const CARD_DOG_UNSENT_MESSAGE =
  'This dog has not finished saving to myK9Show, so a card cannot be taken yet. Wait a moment, or choose another payment.';

export const FORM_MONEY_DOG_UNSENT_MESSAGE =
  'This dog has not finished saving to myK9Show, so the money already on this form cannot be used yet. Wait a moment, or choose another payment.';

export const WAITLIST_DOG_UNSENT_MESSAGE =
  'This dog has not finished saving to myK9Show, so it cannot join a waitlist yet. Wait a moment, or go back to Classes and choose Enter anyway.';

const dogIdsOf = (selections: ClassSelectionData[]) =>
  selections.filter(s => s.selectedClasses.length > 0).map(s => s.dogId);

const entryTargets = async (showId: string) =>
  (await targetsForTables(showId, new Set<UploadSyncTarget['name']>(['entries']))).targets;

/** What the entry is: the same content pressed again is the same submission. */
export function staffEntryContentKey(
  ctx: Pick<
    SubmitPaymentStepContext,
    'showId' | 'paymentMethod' | 'paymentDetails' | 'ownerResolution' | 'handlerAssignments'
  >,
  selections: ClassSelectionData[]
): string {
  return JSON.stringify([
    ctx.showId,
    ctx.ownerResolution,
    ctx.paymentMethod,
    ctx.paymentDetails,
    selections,
    ctx.handlerAssignments,
  ]);
}

/**
 * Online, a dog added a moment ago may still be uploading: send it first, so the entry takes the
 * ordinary path. A slow or failed upload is not an error here; the entry is then kept on the device.
 */
export async function sendUnsentDogs(
  ctx: Pick<SubmitPaymentStepContext, 'showId' | 'triggerSync'>,
  selections: ClassSelectionData[]
): Promise<void> {
  if (serverOutOfReach() || !(await hasUnsentDog(dogIdsOf(selections)))) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      ctx.triggerSync(await entryTargets(ctx.showId)),
      new Promise<void>(resolve => {
        timer = setTimeout(resolve, SEND_DOG_WAIT_MS);
      }),
    ]);
  } catch (error) {
    console.error('Sending a new dog before its entry failed:', error);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Whether this entry is kept on the device. Throws when it must be but cannot be: a card or the
 * form's money needs the server, and an entry that may already be saved must not be saved twice.
 */
export async function savesOnDevice(
  ctx: Pick<SubmitPaymentStepContext, 'paymentMethod' | 'entryAttempt'>,
  selections: ClassSelectionData[],
  paperWaivers: PaperWaiverFiling | undefined
): Promise<boolean> {
  // Waivers come back unfiled when the server could not be reached to file them, or has not
  // received the dog yet.
  const outOfReach = serverOutOfReach();
  const dogUnsent = await hasUnsentDog(dogIdsOf(selections));
  if (!outOfReach && !dogUnsent && paperWaivers === undefined) return false;
  if (ctx.entryAttempt.current?.mayBeSaved) throw new PlainEntryError(ENTRY_UNCONFIRMED_MESSAGE);
  assertWorksOnDevice(ctx.paymentMethod, selections, outOfReach || !dogUnsent);
  return true;
}

/**
 * Why an entry kept on this device cannot carry this payment or waitlist request, or null. The
 * Payment step says it before Submit and the save asks again: she wanted the waitlist, so entering
 * the dog over the limit instead is hers to decide.
 */
export function needsServerReason(
  method: SubmitPaymentStepContext['paymentMethod'],
  selections: readonly ClassSelectionData[],
  /** The server cannot be reached; otherwise it only waits for a dog. */
  outOfReach: boolean
): string | null {
  if (method === 'credit_card') {
    return outOfReach ? STAFF_CARD_OFFLINE_REASON : CARD_DOG_UNSENT_MESSAGE;
  }
  if (method === 'form_money') {
    return outOfReach ? FORM_MONEY_OFFLINE_MESSAGE : FORM_MONEY_DOG_UNSENT_MESSAGE;
  }
  if (selections.some(s => s.selectedClasses.some(c => c.fullClassChoice === 'waitlist'))) {
    return outOfReach ? WAITLIST_OFFLINE_MESSAGE : WAITLIST_DOG_UNSENT_MESSAGE;
  }
  return null;
}

function assertWorksOnDevice(...args: Parameters<typeof needsServerReason>): void {
  const reason = needsServerReason(...args);
  if (reason) throw new PlainEntryError(reason);
}

/** The connection failed before the entry was sent, so nothing of it is on the server. */
export function canStillSaveOnDevice(
  /** This press's attempt: null until every check before the send has passed. */
  attempt: StaffEntryAttempt | null,
  error: unknown
): boolean {
  return (
    attempt?.mayBeSaved === false &&
    !(error instanceof PlainEntryError) &&
    // `serverUnreachable` says yes to anything while offline, a refusal received just before included.
    !serverRefused(error) &&
    serverUnreachable(error)
  );
}

export async function saveEntryOnDevice(
  ctx: SubmitPaymentStepContext,
  selections: ClassSelectionData[],
  paperWaivers: PaperWaiverFiling | undefined
): Promise<void> {
  assertWorksOnDevice(ctx.paymentMethod, selections, true);
  const saved = await submitOfflineLateEntry({
    showId: ctx.showId,
    classSelections: selections,
    handlerAssignments: ctx.handlerAssignments,
    classes: ctx.classes,
    paymentMethod: ctx.paymentMethod,
    paymentStatus: ctx.paymentStatus,
    paymentDetails: ctx.paymentDetails,
    showFeeInfo: ctx.showFeeInfo,
    canRecordDeskPayment: ctx.canRecordDeskPayment,
    paperWaivers,
  });

  if (saved.armbandAssignments.length > 0) ctx.setArmbandAssignments(saved.armbandAssignments);
  ctx.setEntryOutcomes(saved.entryOutcomes);
  ctx.setCreatedEntryOutcomes([]);
  ctx.discardDraftsWithoutFinalSave(handledClasses(selections, saved.entryOutcomes));
  ctx.setRegistrationNumber(buildDeviceEntryNumber(saved.entryIds));
  ctx.markStepComplete(ctx.currentStep);
  ctx.setCurrentStep(prev => prev + 1);
  // MYK9-1930: upload the entry and pull this show's entries back in the same pass. The server
  // gives the entry its form on that upload, and the untargeted pass never downloads a show's
  // entries, so without this the device keeps the formless copy.
  // Last, and never an error here: the entry is saved, so a second press must not be invited.
  try {
    void ctx.triggerSync(await entryTargets(ctx.showId));
  } catch (error) {
    console.error('Starting the upload of an entry saved on this device failed:', error);
  }
}
