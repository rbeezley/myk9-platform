import type { ArmbandAssignment } from '@/components/shows/RegistrationWorkflow/ConfirmationStep.types';
import {
  getShowEntryFee,
  parseJuniorHandlerFee,
  showDayOfShowContext,
  type ShowFeeInfo,
} from '@/components/shows/RegistrationWorkflow/PaymentStep/utils';
import { currentCalendarDate, isDayOfShowEntry } from '@/features/_shared/isDayOfShowEntry';
import { queuePaperWaivers, type PaperWaiverFiling } from '@/features/waivers/queuePaperWaivers';
import { getTrialTimezone } from '@/features/registries';
import {
  replicatedArmbandsTable,
  replicatedDogRegistrationsTable,
  replicatedDogsTable,
  replicatedEntriesTable,
  replicatedShowsTable,
  type ReplicatedEntry,
} from '@/services/replication';
import { rowsOrThrow } from '@/services/database/_shared/readRows';
import { resolveStartNumber } from '@/utils/armbandUtils';
import type {
  ClassSelectionData,
  HandlerInfo,
  PaymentDetails,
  PaymentMethod,
  PaymentStatus,
} from '@/types/show-registration-types';
import { PaymentStatus as PaymentStatusEnum } from '@/types/show-registration-types';
import { makeHandlerKey } from '@/types/show-registration-types';
import { generateUUID } from '@/utils/idUtils';
import type { EntrySubmissionOutcome } from '@/services/database/entries';
import { countOfflineEntry, loadOfflineCapacityCounts } from './offlineCapacityOverride';
import { PlainEntryError } from './entrySubmitErrorCopy';
import { LOOKS_FULL_UNANSWERED, SHOW_ENTRIES_UNREADABLE } from './offlineLateEntryCopy';
import { loadProvisionalHolds } from './provisionalHold';
import {
  assertMayRecordDeskPayment,
  assertReceivedMethodChosen,
  groupPaymentNote,
  secretaryReceivedMethod,
} from './secretaryReceivedPayment';

/**
 * MYK9-878: a direct insert carries the secretary's "charge junior handler fee"
 * choice as a non-NULL `entries.junior_fee_override_by`. The value is only a
 * request marker (the nil UUID): `trg_entries_junior_fee` checks the caller is the
 * show secretary or a site admin, then overwrites it with their people id.
 */
export const JUNIOR_FEE_OVERRIDE_REQUEST = '00000000-0000-0000-0000-000000000000';

interface ClassLike {
  id: string;
  entryFee?: number | undefined;
}

export interface SubmitOfflineLateEntryParams {
  showId: string;
  classSelections: ClassSelectionData[];
  handlerAssignments: Record<string, HandlerInfo>;
  classes: ClassLike[];
  paymentMethod: PaymentMethod | undefined;
  paymentStatus?: PaymentStatus | undefined;
  paymentDetails?: PaymentDetails | undefined;
  showFeeInfo: ShowFeeInfo;
  /** MYK9-2656: only a resolved `true` lets a fee-bearing entry be saved as paid (fails closed). */
  canRecordDeskPayment?: boolean | undefined;
  /** MYK9-3109: paper waivers not yet recorded on the server; queued ahead of the entries. */
  paperWaivers?: PaperWaiverFiling | undefined;
}

export interface SubmitOfflineLateEntryResult {
  armbandAssignments: ArmbandAssignment[];
  entryIds: string[];
  entryOutcomes: EntrySubmissionOutcome[];
}

interface DogReservation {
  armband: string;
  dependencyIds: string[];
}

function paymentStatusFor(
  method: PaymentMethod,
  paymentStatus?: PaymentStatus
): ReplicatedEntry['paymentStatus'] {
  if (method === 'waived') return 'waived';
  if (method === 'secretary_paid' || method === 'group_payment') return 'paid';
  if (
    paymentStatus === PaymentStatusEnum.PAID_BY_CASH ||
    paymentStatus === PaymentStatusEnum.PAID_BY_CHECK ||
    paymentStatus === PaymentStatusEnum.PAID_ONLINE
  ) {
    return 'paid';
  }
  return 'pending';
}

/**
 * MYK9-677: the day the desk received this late entry's money, for the Show
 * Closeout card. Only a PAID entry has one: the date the secretary typed, or
 * today on the SHOW's calendar (never the browser's). A pending entry has
 * received nothing, so it stays null whatever was typed.
 */
export function lateEntryPaymentReceivedOn(
  entryPaymentStatus: ReplicatedEntry['paymentStatus'],
  paymentDetails: PaymentDetails | undefined,
  showTimeZone: string | undefined,
  now: Date = new Date()
): string | null {
  // Nothing has been received yet: no date, even one the secretary typed. The
  // ledger dates a payment by this column, so a date written now would place
  // money on a day it was not received once the entry is marked paid later.
  if (entryPaymentStatus !== 'paid') return null;
  const typed = paymentDetails?.paymentDate?.trim();
  if (typed) return typed;
  return currentCalendarDate(now, showTimeZone ?? getTrialTimezone(undefined));
}

function maxArmbandNumber(armbands: Array<{ armbandNumber: string }>): string | null {
  const max = armbands
    .map(armband => parseInt(armband.armbandNumber, 10))
    .filter(number => Number.isFinite(number))
    .reduce((currentMax, number) => Math.max(currentMax, number), 0);

  return max > 0 ? String(max) : null;
}

/**
 * MYK9-868: where a late entry runs. A class that already has a run order takes
 * the entry AFTER its last position, so it carries a stored position like every
 * other dog (the exhibitor's place in line and the judge's list both read
 * `run_order`; a NULL one fell out of both). A class with no run order yet is
 * left unset, because a preset or hand placement will order the whole class.
 * Returns the next position per class, advanced by the caller for each entry.
 */
function nextRunOrderByClass(
  entries: Array<{ classId?: string | undefined; runOrder?: number | undefined }>
): Map<string, number> {
  const next = new Map<string, number>();
  for (const { classId, runOrder } of entries) {
    if (!classId || !runOrder || runOrder <= 0) continue;
    next.set(classId, Math.max(next.get(classId) ?? 1, runOrder + 1));
  }
  return next;
}

export async function submitOfflineLateEntry({
  showId,
  classSelections,
  handlerAssignments,
  classes,
  paymentMethod,
  paymentStatus,
  paymentDetails,
  showFeeInfo,
  canRecordDeskPayment,
  paperWaivers,
}: SubmitOfflineLateEntryParams): Promise<SubmitOfflineLateEntryResult> {
  if (!paymentMethod) {
    throw new Error('Payment method is required to save a late entry');
  }
  if (paymentMethod === 'credit_card') {
    throw new Error('Offline late entries cannot use card checkout');
  }
  // MYK9-2149: the form's money is an online desk choice (it needs the server's read).
  if (paymentMethod === 'form_money') {
    throw new Error('Offline late entries cannot use the money already on a form');
  }

  // ONE rule, shared with the fee tier and restated by `submit_show_entries`
  // (MYK9-642). This used to be a hardcoded `true`: the dialog is normally used
  // at the desk on show day, but "normally" is not a registry bucket, and the
  // sibling wizard path recorded the opposite fact about the same entry.
  // Evaluated once so every entry in one submission lands in the same bucket
  // even if the clock crosses midnight mid-loop.
  const entryIsDayOfShow = isDayOfShowEntry(showDayOfShowContext(showFeeInfo));
  const classesById = new Map(classes.map(cls => [cls.id, cls]));
  // MYK9-878: only where the show has a junior tier, and never on a waived entry.
  const chargeJuniorFee =
    paymentMethod !== 'waived' &&
    paymentDetails?.chargeJuniorFee === true &&
    parseJuniorHandlerFee(showFeeInfo) !== null;
  const feeFor = (classId: string) =>
    paymentMethod === 'waived'
      ? 0
      : getShowEntryFee(
          showFeeInfo,
          classesById.get(classId)?.entryFee,
          entryIsDayOfShow,
          chargeJuniorFee
        );
  // MYK9-677: money received at the desk names cash or check, refused before
  // any row is written. The entry then carries that method, which is what the
  // server's ledger trigger reads when this entry syncs.
  const feeTotal = classSelections.reduce(
    (sum, selection) =>
      sum + selection.selectedClasses.reduce((acc, cls) => acc + feeFor(cls.classId), 0),
    0
  );
  // MYK9-2656: refused before any local write when the caller may not record money. Nothing
  // checks an offline entry before it is saved, so the question is the status it will be
  // saved with: a method paid at the desk, or a restored "paid by cash/check/online" status.
  const entryPaymentStatus = paymentStatusFor(paymentMethod, paymentStatus);
  assertMayRecordDeskPayment(
    entryPaymentStatus === 'paid',
    classSelections.flatMap(selection => selection.selectedClasses.map(cls => feeFor(cls.classId))),
    canRecordDeskPayment
  );
  assertReceivedMethodChosen(paymentMethod, paymentDetails, feeTotal);
  const receivedMethod = secretaryReceivedMethod(paymentMethod, paymentDetails);
  // MYK9-3131: a club or group payment files no date or reference typed under another choice
  // (the group choice shows no date field, so it is dated today). Its group reference goes in
  // the payment note, never the reference, which the server copies into the check number.
  const isGroupPayment = paymentMethod === 'group_payment';
  const paymentReceivedOn = lateEntryPaymentReceivedOn(
    entryPaymentStatus,
    isGroupPayment ? undefined : paymentDetails,
    showFeeInfo.entryWindowTimezone
  );
  const receivedReference = isGroupPayment
    ? null
    : (paymentDetails?.paymentReference ?? paymentDetails?.checkNumber ?? null);
  const receivedNotes = isGroupPayment
    ? groupPaymentNote(paymentMethod, paymentDetails)
    : (paymentDetails?.paymentNotes ?? null);

  const capacitySelections = classSelections.flatMap(selection =>
    selection.selectedClasses.map(selectedClass => ({
      key: makeHandlerKey(selection.dogId, selectedClass.classId),
      classId: selectedClass.classId,
      overLimitChosen: selectedClass.fullClassChoice === 'enter',
    }))
  );
  const [cachedShow, showArmbands, capacityCounts] = await Promise.all([
    replicatedShowsTable.getShowById(showId),
    replicatedArmbandsTable.getByShow(showId),
    // Refuses a class whose trial is not on this device, so every line below has one.
    loadOfflineCapacityCounts(
      showId,
      capacitySelections.map(line => line.classId)
    ),
  ]);
  const { overrides: capacityOverrides } = countOfflineEntry({
    ...capacityCounts,
    selections: capacitySelections,
  });
  // MYK9-3666: only the secretary takes a class over its limit, so a line that filled since she
  // picked it is asked about, never saved.
  if (capacitySelections.some(line => capacityOverrides[line.key] && !line.overLimitChosen)) {
    throw new PlainEntryError(LOOKS_FULL_UNANSWERED);
  }
  // MYK9-3666: a dog's selection spans trials and keeps only the last one picked, so each line's
  // trial comes from its class.
  const classTrials = new Map(capacityCounts.classes.map(cls => [cls.id, cls.trialId]));
  const trialOf = (selection: ClassSelectionData, classId: string) =>
    classTrials.get(classId) ?? selection.trialId;
  const isProvisionallyHeld = await loadProvisionalHolds(
    classSelections.flatMap(selection =>
      selection.selectedClasses.map(({ classId }) => ({
        dogId: selection.dogId,
        trialId: trialOf(selection, classId),
        classIds: [classId],
      }))
    )
  );
  // Read AFTER the capacity check: it runs the show-entries sync guard, which
  // fills a cold or partial replica. A snapshot taken alongside it could miss
  // the rows that hold the last run order and hand out an occupied position.
  const showEntries = await rowsOrThrow(
    replicatedEntriesTable.getByShowWithStatus(showId),
    SHOW_ENTRIES_UNREADABLE
  );
  const nextRunOrder = nextRunOrderByClass(showEntries);
  const startingArmbandNumber = cachedShow?.startingArmbandNumber ?? 100;
  let nextArmband = resolveStartNumber(maxArmbandNumber(showArmbands), startingArmbandNumber);
  const dogReservations = new Map<string, DogReservation>();
  const armbandAssignments: ArmbandAssignment[] = [];
  const entryIds: string[] = [];
  const entryOutcomes: EntrySubmissionOutcome[] = [];

  // Every dog's pending-write dependencies are read before anything is queued:
  // a failed device read then stops the submission with nothing written,
  // rather than after some dogs' armbands and entries are already queued
  // (MYK9-774).
  const dependencyIdsByDog = new Map<string, string[]>();
  for (const dogId of new Set(classSelections.map(selection => selection.dogId))) {
    dependencyIdsByDog.set(dogId, [
      ...(await replicatedDogsTable.getPendingMutationIdsForRow(dogId)),
      ...(await replicatedDogRegistrationsTable.getPendingMutationIdsForDog(dogId)),
    ]);
  }

  // MYK9-3109: queued before anything else of this entry, and every entry waits for them.
  // Only the dogs with a class: the ones the ticks covered and the owner was checked for.
  const enteredDogIds = [
    ...new Set(classSelections.filter(s => s.selectedClasses.length > 0).map(s => s.dogId)),
  ];
  const waiverMutationIds = paperWaivers
    ? await queuePaperWaivers({
        showId,
        dogIds: enteredDogIds,
        filing: paperWaivers,
        dependsOn: [...new Set(enteredDogIds.flatMap(id => dependencyIdsByDog.get(id) ?? []))],
      })
    : [];

  for (const selection of classSelections) {
    const dogDependencyIds = dependencyIdsByDog.get(selection.dogId) ?? [];
    let reservation = dogReservations.get(selection.dogId);
    if (!reservation) {
      const existingArmband = showArmbands.find(armband => armband.dogId === selection.dogId);
      if (existingArmband) {
        reservation = {
          armband: existingArmband.armbandNumber,
          dependencyIds: await replicatedArmbandsTable.getPendingMutationIdsForRow(
            existingArmband.id
          ),
        };
      } else {
        const armband = String(nextArmband++);
        const armbandMutationId = await replicatedArmbandsTable.upsertAssignedArmband({
          showId,
          dogId: selection.dogId,
          armbandNumber: armband,
          dependsOn: dogDependencyIds,
        });
        reservation = {
          armband,
          dependencyIds: armbandMutationId ? [armbandMutationId] : [],
        };
        armbandAssignments.push({ dogId: selection.dogId, armband });
      }
      dogReservations.set(selection.dogId, reservation);
    }
    const dependencyIds = [...dogDependencyIds, ...reservation.dependencyIds, ...waiverMutationIds];

    for (const selectedClass of selection.selectedClasses) {
      const handler = handlerAssignments[makeHandlerKey(selection.dogId, selectedClass.classId)];
      const trialId = trialOf(selection, selectedClass.classId);
      const entryFee = feeFor(selectedClass.classId);
      const entryPaymentMethod = receivedMethod && entryFee > 0 ? receivedMethod : paymentMethod;
      const capacityOverride =
        capacityOverrides[makeHandlerKey(selection.dogId, selectedClass.classId)] === true;
      const submittedAt = new Date().toISOString();
      const runOrder = nextRunOrder.get(selectedClass.classId);
      // MYK9-1162: no server verdict yet for a row made on this device.
      const held = isProvisionallyHeld(selection.dogId, trialId, selectedClass.classId);
      if (runOrder !== undefined) nextRunOrder.set(selectedClass.classId, runOrder + 1);
      const entry: ReplicatedEntry = {
        id: generateUUID(),
        dogId: selection.dogId,
        showId,
        classId: selectedClass.classId,
        trialId,
        trial_id: trialId,
        handler: handler?.handlerName || '',
        handlerId: handler?.handlerId,
        isDayOfShow: entryIsDayOfShow,
        entrySource: 'myk9',
        capacityOverride,
        paymentMethod: entryPaymentMethod,
        paymentStatus: entryPaymentStatus,
        entryStatus: 'confirmed',
        entry_status: 'confirmed',
        entryFee,
        ...(chargeJuniorFee ? { juniorFeeOverrideBy: JUNIOR_FEE_OVERRIDE_REQUEST } : {}),
        armband: reservation.armband,
        ...(runOrder !== undefined ? { runOrder } : {}),
        jumpHeight: selectedClass.jumpHeight,
        moveUpRequested: selectedClass.moveUpRequested,
        move_up_requested: selectedClass.moveUpRequested,
        // Secretary payment bookkeeping goes to its own columns (20260828200000).
        // It used to be written into `special_requests` -- the exhibitor-facing
        // field that can surface on ring paperwork -- while the check number and
        // payment date were dropped entirely.
        paymentReference: receivedReference,
        payment_reference: receivedReference,
        paymentReceivedOn,
        payment_received_on: paymentReceivedOn,
        paymentNotes: receivedNotes,
        payment_notes: receivedNotes,
        submittedAt,
        updated_at: submittedAt,
        // View-only: never uploaded (`entryToSupabaseRow`); the server's verdict
        // replaces it on the next sync.
        ...(held ? { awaitingRegistrationNumber: true, awaiting_registration_number: true } : {}),
      };

      const createdEntry = await replicatedEntriesTable.createEntry(entry, dependencyIds);
      entryIds.push(createdEntry.id);
      entryOutcomes.push({
        dogId: selection.dogId,
        classId: selectedClass.classId,
        outcome: 'created',
        entryId: createdEntry.id,
        waitlistEntryId: null,
        waitlistPosition: null,
        feeCents: Math.round(entryFee * 100),
        capacityOverride,
      });
    }
  }

  return { armbandAssignments, entryIds, entryOutcomes };
}
