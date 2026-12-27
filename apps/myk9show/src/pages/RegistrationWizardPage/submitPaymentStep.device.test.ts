/**
 * MYK9-3666: one Add entry. The server takes the entry when it can be reached, this device keeps it
 * when it cannot, and an entry whose answer was lost is never saved twice.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onlineManager } from '@tanstack/react-query';
import type { SubmitPaymentStepContext } from './submitPaymentStep';
import { ENTRY_SUBMIT_FAILED } from '@/features/registration/entrySubmitErrorCopy';
import { submitPaymentStep } from './submitPaymentStep';
import {
  CARD_DOG_UNSENT_MESSAGE,
  FORM_MONEY_OFFLINE_MESSAGE,
  WAITLIST_OFFLINE_MESSAGE,
} from './saveEntryOnDevice';
import { makeContextAndOrder } from './submitPaymentStep.testHelpers';
import { STAFF_CARD_OFFLINE_REASON } from '@/components/shows/RegistrationWorkflow/PaymentStep/usePaymentMethodResolution';
import {
  ENTRY_UNCONFIRMED_CHANGED_MESSAGE,
  ENTRY_UNCONFIRMED_MESSAGE,
} from '@/features/registration/staffEntryAttempt';
import {
  CAPACITY_UNREADABLE,
  SHOW_ENTRIES_UNREADABLE,
  STRUCTURE_NOT_LOADED,
} from '@/features/registration/offlineLateEntryCopy';
import type { SubmitShowRegistrationParams } from '@/features/registration/submitShowRegistration';
import { ShowEntriesNotSyncedError } from '@/services/database/entries/requireShowEntriesSynced';
import { PaymentStatus } from '@/types/show-registration-types';

const mocks = vi.hoisted(() => ({
  submitShowRegistration: vi.fn(),
  submitOfflineLateEntry: vi.fn(),
  submitShowEntries: vi.fn(),
  cartCheckout: vi.fn(),
  notifyError: vi.fn(),
  pendingDogWrites: vi.fn(),
}));

vi.mock('./sendSubmittedEntryEmail', async importOriginal => ({
  ...(await importOriginal<typeof import('./sendSubmittedEntryEmail')>()),
  sendSubmittedEntryEmail: vi.fn(),
}));
vi.mock('@/features/registration/submitShowRegistration', () => ({
  submitShowRegistration: mocks.submitShowRegistration,
}));
vi.mock('@/features/registration/submitOfflineLateEntry', () => ({
  submitOfflineLateEntry: mocks.submitOfflineLateEntry,
}));
vi.mock('@/services/database/entries', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/database/entries')>()),
  submitShowEntries: mocks.submitShowEntries,
}));
vi.mock('@/features/registration/registrationCartCheckout', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/registration/registrationCartCheckout')>()),
  submitRegistrationCartCheckout: mocks.cartCheckout,
}));
vi.mock('@/lib/notifications', () => ({
  notifications: { error: mocks.notifyError, warning: vi.fn() },
}));
vi.mock('@/services/replication', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/replication')>();
  return {
    ...actual,
    replicatedDogsTable: { getPendingMutationIdsForRow: mocks.pendingDogWrites },
    replicatedDogRegistrationsTable: { getPendingMutationIdsForDog: async () => [] },
  };
});

/** What postgrest-js hands back when the request never got an answer. */
const dropped = () => Object.assign(new Error('TypeError: Failed to fetch'), { code: '' });
const refused = () => Object.assign(new Error('refused'), { code: '42501' });

const SENT = {
  aborted: false,
  registrationNumber: 'REG-1',
  armbandAssignments: [],
  armbandFailures: [],
};

/** Submits through the deps the step injects, so what reaches the server call is what is tested. */
function sendThroughDeps() {
  mocks.submitShowRegistration.mockImplementation(async (params: SubmitShowRegistrationParams) => {
    await params.deps.submitShowEntries!({
      submissionId: params.deps.createSubmissionId!(),
    } as never);
    return SENT;
  });
}
const sentIds = () => mocks.submitShowEntries.mock.calls.map(([params]) => params.submissionId);

const goOffline = () => onlineManager.setOnline(false);

function staffEntry(overrides: Partial<SubmitPaymentStepContext> = {}) {
  return makeContextAndOrder({
    currentWorkflowMode: 'secretary_new',
    paymentMethod: 'cash',
    paymentStatus: PaymentStatus.PAID_BY_CASH,
    classSelections: [
      { dogId: 'dog-1', trialId: 'trial-1', selectedClasses: [{ classId: 'class-1' }] },
    ],
    ...overrides,
  });
}

describe('one Add entry, with or without internet (MYK9-3666)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    onlineManager.setOnline(true);
    mocks.pendingDogWrites.mockResolvedValue([]);
    mocks.submitShowRegistration.mockResolvedValue(SENT);
    mocks.submitShowEntries.mockResolvedValue({});
    mocks.submitOfflineLateEntry.mockResolvedValue({
      armbandAssignments: [{ dogId: 'dog-1', armband: '13' }],
      entryIds: ['entry-1'],
      entryOutcomes: [
        { dogId: 'dog-1', classId: 'class-1', outcome: 'created', capacityOverride: true },
      ],
    });
  });

  afterEach(() => {
    onlineManager.setOnline(true);
    vi.restoreAllMocks();
  });

  it('online, sends the entry to the server and keeps no copy here', async () => {
    const { ctx } = staffEntry();
    await submitPaymentStep(ctx);
    expect(mocks.submitShowRegistration).toHaveBeenCalledTimes(1);
    expect(mocks.submitOfflineLateEntry).not.toHaveBeenCalled();
  });

  it('offline, saves the entry and its payment on this device and starts the upload', async () => {
    goOffline();
    const { ctx } = staffEntry();
    await submitPaymentStep(ctx);

    expect(mocks.submitOfflineLateEntry).toHaveBeenCalledWith(
      expect.objectContaining({
        showId: 'show-1',
        paymentMethod: 'cash',
        paymentStatus: PaymentStatus.PAID_BY_CASH,
        classSelections: ctx.classSelections,
      })
    );
    expect(mocks.submitShowRegistration).not.toHaveBeenCalled();
    expect(ctx.setRegistrationNumber).toHaveBeenCalledWith('LOCAL-ENTRY1');
    expect(ctx.setArmbandAssignments).toHaveBeenCalledWith([{ dogId: 'dog-1', armband: '13' }]);
    // Entered over the limit: the receipt says so.
    expect(ctx.setEntryOutcomes).toHaveBeenCalledWith([
      expect.objectContaining({ capacityOverride: true, outcome: 'created' }),
    ]);
    expect(ctx.cart.clearCart).not.toHaveBeenCalled();
    // MYK9-1930: the same pass uploads the entry and pulls the show's entries back, once.
    expect(ctx.triggerSync).toHaveBeenCalledTimes(1);
    expect(ctx.triggerSync).toHaveBeenCalledWith([{ name: 'entries', scopeId: 'show-1' }]);
    expect(ctx.markStepComplete).toHaveBeenCalledWith(ctx.currentStep);
  });

  it('offline, hands paper waivers to the device save', async () => {
    goOffline();
    const filing = { waivers: ['w1'] } as never;
    const { ctx } = staffEntry({ recordWaiverAcceptances: vi.fn(async () => filing) });
    await submitPaymentStep(ctx);
    expect(mocks.submitOfflineLateEntry).toHaveBeenCalledWith(
      expect.objectContaining({ paperWaivers: filing })
    );
  });

  it('never saves an exhibitor entry on the device', async () => {
    goOffline();
    const { ctx } = staffEntry({ currentWorkflowMode: 'exhibitor', paymentMethod: 'check' });
    await submitPaymentStep(ctx);
    expect(mocks.submitOfflineLateEntry).not.toHaveBeenCalled();
  });

  it.each([
    ['a card', 'credit_card' as const, STAFF_CARD_OFFLINE_REASON],
    ['the money on the form', 'form_money' as const, FORM_MONEY_OFFLINE_MESSAGE],
  ])('offline, refuses %s and says why', async (_label, paymentMethod, message) => {
    goOffline();
    const { ctx } = staffEntry({ paymentMethod });
    await submitPaymentStep(ctx);
    expect(mocks.submitOfflineLateEntry).not.toHaveBeenCalled();
    expect(mocks.submitShowRegistration).not.toHaveBeenCalled();
    expect(mocks.cartCheckout).not.toHaveBeenCalled();
    expect(mocks.notifyError).toHaveBeenCalledWith(message);
  });

  it('offline, does not turn a waitlist choice into an entry over the limit', async () => {
    goOffline();
    const { ctx } = staffEntry({
      classSelections: [
        {
          dogId: 'dog-1',
          trialId: 'trial-1',
          selectedClasses: [{ classId: 'class-1', fullClassChoice: 'waitlist' }],
        },
      ],
    });
    await submitPaymentStep(ctx);
    expect(mocks.submitOfflineLateEntry).not.toHaveBeenCalled();
    expect(mocks.notifyError).toHaveBeenCalledWith(WAITLIST_OFFLINE_MESSAGE);
  });

  it.each([
    ['no choice', undefined],
    ['"Payment received", which the page starts on', 'secretary_paid' as const],
    ['a card picked before', 'credit_card' as const],
    ['the form money picked before', 'form_money' as const],
  ])('online, a waitlist-only entry records no money with %s', async (_label, paymentMethod) => {
    const setStaffCardRequest = vi.fn();
    const { ctx } = staffEntry({
      paymentMethod,
      setStaffCardRequest,
      classSelections: [
        {
          dogId: 'dog-1',
          trialId: 'trial-1',
          selectedClasses: [{ classId: 'class-1', fullClassChoice: 'waitlist' }],
        },
      ],
    });
    await submitPaymentStep(ctx);
    expect(mocks.submitShowRegistration).toHaveBeenCalledWith(
      expect.objectContaining({ paymentMethod: 'check' })
    );
    // No card is asked for on the receipt either.
    expect(setStaffCardRequest).toHaveBeenCalledWith(null);
  });

  describe('a dog added here that has not uploaded yet', () => {
    it('is sent first, then the entry goes to the server', async () => {
      mocks.pendingDogWrites.mockResolvedValueOnce(['m1']).mockResolvedValue([]);
      const { ctx } = staffEntry();
      await submitPaymentStep(ctx);
      expect(ctx.triggerSync).toHaveBeenCalledWith([{ name: 'entries', scopeId: 'show-1' }]);
      expect(mocks.submitShowRegistration).toHaveBeenCalledTimes(1);
    });

    it('that stays unsent is kept on this device with its entry', async () => {
      mocks.pendingDogWrites.mockResolvedValue(['m1']);
      const { ctx } = staffEntry();
      await submitPaymentStep(ctx);
      expect(mocks.submitOfflineLateEntry).toHaveBeenCalledTimes(1);
      expect(mocks.submitShowRegistration).not.toHaveBeenCalled();
    });

    it('that stays unsent cannot be paid by card yet', async () => {
      mocks.pendingDogWrites.mockResolvedValue(['m1']);
      const { ctx } = staffEntry({ paymentMethod: 'credit_card' });
      await submitPaymentStep(ctx);
      expect(mocks.notifyError).toHaveBeenCalledWith(CARD_DOG_UNSENT_MESSAGE);
    });
  });

  describe('the internet drops partway', () => {
    it('before the entry was sent: keeps it on this device', async () => {
      mocks.submitShowRegistration.mockRejectedValue(dropped());
      const { ctx } = staffEntry();
      await submitPaymentStep(ctx);
      expect(mocks.submitOfflineLateEntry).toHaveBeenCalledTimes(1);
      expect(mocks.notifyError).not.toHaveBeenCalled();
    });

    it('while it was being sent: says it may be saved, and keeps no second copy', async () => {
      sendThroughDeps();
      mocks.submitShowEntries.mockRejectedValue(dropped());
      const { ctx } = staffEntry();
      await submitPaymentStep(ctx);
      expect(mocks.notifyError).toHaveBeenCalledWith(ENTRY_UNCONFIRMED_MESSAGE);

      goOffline();
      await submitPaymentStep(ctx);
      expect(mocks.submitOfflineLateEntry).not.toHaveBeenCalled();
      expect(mocks.notifyError).toHaveBeenLastCalledWith(ENTRY_UNCONFIRMED_MESSAGE);
    });

    it('pressing save again sends the same submission, which cannot enter the dog twice', async () => {
      sendThroughDeps();
      mocks.submitShowEntries.mockRejectedValueOnce(dropped());
      const { ctx } = staffEntry();
      await submitPaymentStep(ctx);
      await submitPaymentStep(ctx);
      const [first, second] = sentIds();
      expect(first).toBeTruthy();
      expect(second).toBe(first);
    });

    it('a refused resend does not settle the first send: still no second copy here', async () => {
      sendThroughDeps();
      mocks.submitShowEntries
        .mockRejectedValueOnce(dropped())
        .mockRejectedValueOnce(Object.assign(new Error('JWT expired'), { code: 'PGRST301' }));
      const { ctx } = staffEntry();
      await submitPaymentStep(ctx);
      await submitPaymentStep(ctx);

      goOffline();
      await submitPaymentStep(ctx);
      expect(mocks.submitOfflineLateEntry).not.toHaveBeenCalled();
      expect(mocks.notifyError).toHaveBeenLastCalledWith(ENTRY_UNCONFIRMED_MESSAGE);
    });

    it('a confirmed entry is done: the next one keyed here is a new submission', async () => {
      sendThroughDeps();
      const { ctx } = staffEntry();
      await submitPaymentStep(ctx);
      await submitPaymentStep({ ...ctx, paymentMethod: 'check' });
      const [first, second] = sentIds();
      expect(second).toBeTruthy();
      expect(second).not.toBe(first);
    });

    it('refuses a changed entry while the first may be saved', async () => {
      sendThroughDeps();
      mocks.submitShowEntries.mockRejectedValueOnce(dropped());
      const { ctx } = staffEntry();
      await submitPaymentStep(ctx);
      await submitPaymentStep({ ...ctx, paymentMethod: 'check' });
      expect(mocks.submitShowEntries).toHaveBeenCalledTimes(1);
      expect(mocks.notifyError).toHaveBeenLastCalledWith(ENTRY_UNCONFIRMED_CHANGED_MESSAGE);
    });

    it('a refusal clears the way: the corrected entry is a new submission', async () => {
      sendThroughDeps();
      mocks.submitShowEntries.mockRejectedValueOnce(refused());
      const { ctx } = staffEntry();
      await submitPaymentStep(ctx);
      expect(mocks.submitOfflineLateEntry).not.toHaveBeenCalled();
      await submitPaymentStep({ ...ctx, paymentMethod: 'check' });
      const [first, second] = sentIds();
      expect(second).toBeTruthy();
      expect(second).not.toBe(first);
    });
  });

  it('a device save that fails shows the fixed sentence, never the raw error', async () => {
    goOffline();
    mocks.submitOfflineLateEntry.mockRejectedValueOnce(new Error('Failed to add entry'));
    const { ctx } = staffEntry();
    await submitPaymentStep(ctx);
    expect(mocks.notifyError).toHaveBeenCalledTimes(1);
    expect(mocks.notifyError).toHaveBeenCalledWith(ENTRY_SUBMIT_FAILED.organizerSubmit);
  });

  // The device save stops before anything is written when this device cannot read what it needs.
  it.each([
    Object.assign(new Error(CAPACITY_UNREADABLE), { name: 'ReplicaReadError' }),
    new Error(STRUCTURE_NOT_LOADED),
    Object.assign(new Error(SHOW_ENTRIES_UNREADABLE), { name: 'ReplicaReadError' }),
    new ShowEntriesNotSyncedError(),
  ])('shows the device sentence "$message" as it is', async failure => {
    goOffline();
    mocks.submitOfflineLateEntry.mockRejectedValueOnce(failure);
    const { ctx } = staffEntry();
    await submitPaymentStep(ctx);
    expect(mocks.notifyError).toHaveBeenCalledWith(failure.message);
  });
});
