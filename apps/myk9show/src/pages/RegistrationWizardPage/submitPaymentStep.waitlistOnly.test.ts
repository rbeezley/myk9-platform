/**
 * MYK9-2685: an exhibitor's "Join waitlist" takes the one wait-list path (`join_waitlists` →
 * `add_to_waitlist`): never the entry RPC, never the card checkout, no payment method.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { submitPaymentStep } from './submitPaymentStep';
import { ENTRY_SUBMIT_FAILED } from '@/features/registration/entrySubmitErrorCopy';
import { makeContextAndOrder } from './submitPaymentStep.testHelpers';

const submitShowRegistrationMock = vi.hoisted(() => vi.fn());
const submitRegistrationCartCheckoutMock = vi.hoisted(() => vi.fn());
const joinWaitlistsMock = vi.hoisted(() => vi.fn());
const notificationErrorMock = vi.hoisted(() => vi.fn());
const notificationWarningMock = vi.hoisted(() => vi.fn());

vi.mock('@/features/registration/submitShowRegistration', () => ({
  submitShowRegistration: submitShowRegistrationMock,
}));
vi.mock('@/features/registration/registrationCartCheckout', () => ({
  submitRegistrationCartCheckout: submitRegistrationCartCheckoutMock,
}));
vi.mock('@/services/database/entries/joinWaitlists', () => ({
  joinWaitlists: joinWaitlistsMock,
}));
vi.mock('@/lib/notifications', () => ({
  notifications: { error: notificationErrorMock, warning: notificationWarningMock },
}));

const SELECTIONS = [
  {
    dogId: 'dog-1',
    trialId: 'trial-1',
    selectedClasses: [{ classId: 'class-1' }, { classId: 'class-2' }],
  },
];

const FILED = [
  {
    dogId: 'dog-1',
    classId: 'class-1',
    outcome: 'waitlisted',
    entryId: null,
    waitlistEntryId: 'wait-1',
    waitlistPosition: 3,
    feeCents: 0,
    capacityOverride: false,
  },
  {
    dogId: 'dog-1',
    classId: 'class-2',
    outcome: 'waitlisted',
    entryId: null,
    waitlistEntryId: 'wait-2',
    waitlistPosition: 1,
    feeCents: 0,
    capacityOverride: false,
  },
];

function waitlistContext(overrides: Parameters<typeof makeContextAndOrder>[0] = {}) {
  return makeContextAndOrder({
    waitlistOnly: true,
    classSelections: SELECTIONS as never,
    handlerAssignments: {
      'dog-1|class-1': { handlerId: 'person-7', handlerName: 'Pat', isOwner: false },
    },
    ...overrides,
  });
}

describe('submitPaymentStep: Join waitlist (MYK9-2685)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    joinWaitlistsMock.mockResolvedValue(FILED);
  });

  it.each([undefined, 'check', 'credit_card'] as const)(
    'files every line on the wait-list path with no payment method (picker %s)',
    async paymentMethod => {
      const { ctx } = waitlistContext({ paymentMethod });

      await expect(submitPaymentStep(ctx)).resolves.toBe(false);

      expect(joinWaitlistsMock).toHaveBeenCalledWith({
        exhibitorProfileId: 'profile-1',
        lines: [
          { dogId: 'dog-1', classId: 'class-1', handlerId: 'person-7' },
          { dogId: 'dog-1', classId: 'class-2', handlerId: undefined },
        ],
      });
      expect(submitShowRegistrationMock).not.toHaveBeenCalled();
      expect(submitRegistrationCartCheckoutMock).not.toHaveBeenCalled();
    }
  );

  it('shows the receipt from what was filed and retires those lines from the draft', async () => {
    const { ctx } = waitlistContext();

    await submitPaymentStep(ctx);

    expect(ctx.setEntryOutcomes).toHaveBeenCalledWith(FILED);
    expect(ctx.setCreatedEntryOutcomes).toHaveBeenCalledWith([]);
    expect(ctx.setRegistrationNumber).toHaveBeenCalledWith(undefined);
    expect(ctx.discardDraftsWithoutFinalSave).toHaveBeenCalledWith([
      { dogId: 'dog-1', classId: 'class-1' },
      { dogId: 'dog-1', classId: 'class-2' },
    ]);
    expect(ctx.cart.clearCart).toHaveBeenCalledTimes(1);
    expect(ctx.setCurrentStep).toHaveBeenCalledTimes(1);
  });

  it('keeps a staff entry on the entry RPC with its method', async () => {
    submitShowRegistrationMock.mockResolvedValue({ aborted: true });
    const { ctx } = waitlistContext({ currentWorkflowMode: 'secretary_new' });

    await submitPaymentStep(ctx);

    expect(joinWaitlistsMock).not.toHaveBeenCalled();
    expect(submitShowRegistrationMock).toHaveBeenCalledWith(
      expect.objectContaining({ paymentMethod: 'check' })
    );
  });

  it('a spot that opened keeps her on Payment, re-reads availability and says why', async () => {
    const message =
      'Good news: a spot opened in Container Novice A, so it is no longer a waitlist request. Nothing was entered. Check the price and choose how to pay, or remove the class.';
    joinWaitlistsMock.mockRejectedValueOnce(
      Object.assign(new Error(message), { code: 'waitlist_spot_opened' })
    );
    const refreshCapacity = vi.fn();
    const { ctx } = waitlistContext({ refreshCapacity });

    await submitPaymentStep(ctx);

    expect(refreshCapacity).toHaveBeenCalledTimes(1);
    expect(notificationWarningMock).toHaveBeenCalledWith(message, expect.anything());
    expect(notificationErrorMock).not.toHaveBeenCalled();
    expect(ctx.setCurrentStep).not.toHaveBeenCalled();
    expect(ctx.discardDraftsWithoutFinalSave).not.toHaveBeenCalled();
    expect(ctx.cart.clearCart).not.toHaveBeenCalled();
  });

  it('any other failure says the waitlist request was not sent, never a checkout failure', async () => {
    joinWaitlistsMock.mockRejectedValueOnce(new Error('network down'));
    const { ctx } = waitlistContext({ paymentMethod: 'credit_card' });

    await submitPaymentStep(ctx);

    expect(notificationErrorMock).toHaveBeenCalledWith(ENTRY_SUBMIT_FAILED.waitlistJoin);
    expect(ctx.discardDraftsWithoutFinalSave).not.toHaveBeenCalled();
  });
});
