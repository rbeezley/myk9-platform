/**
 * MYK9-2685: an exhibitor's "Join waitlist" goes through the cart's checkout (which files each
 * line through `add_to_waitlist`), whatever the picker held: never the entry RPC, no method.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { submitPaymentStep } from './submitPaymentStep';
import {
  ENTRY_SUBMIT_FAILED,
  WaitlistSpotOpenedError,
} from '@/features/registration/entrySubmitErrorCopy';
import { makeContextAndOrder } from './submitPaymentStep.testHelpers';

const submitShowRegistrationMock = vi.hoisted(() => vi.fn());
const submitRegistrationCartCheckoutMock = vi.hoisted(() => vi.fn());
const startWizardCardCheckoutMock = vi.hoisted(() => vi.fn());
const notificationErrorMock = vi.hoisted(() => vi.fn());
const notificationWarningMock = vi.hoisted(() => vi.fn());

vi.mock('@/features/registration/submitShowRegistration', () => ({
  submitShowRegistration: submitShowRegistrationMock,
}));
vi.mock('@/features/registration/registrationCartCheckout', () => ({
  submitRegistrationCartCheckout: submitRegistrationCartCheckoutMock,
  startWizardCardCheckout: startWizardCardCheckoutMock,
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
  // A dog the exhibitor deselected; its leftover class must not be filed.
  { dogId: 'dog-2', trialId: 'trial-1', selectedClasses: [{ classId: 'class-3' }] },
];

function waitlistContext(overrides: Parameters<typeof makeContextAndOrder>[0] = {}) {
  return makeContextAndOrder({
    waitlistOnly: true,
    selectedDogIds: new Set(['dog-1']),
    classSelections: SELECTIONS as never,
    ...overrides,
  });
}

/** What the hand-off's startCheckout dep passes on, run against the mocked checkout. */
async function startCheckoutArgs() {
  const { deps } = submitRegistrationCartCheckoutMock.mock.calls[0]![0] as {
    deps: { startCheckout: () => Promise<unknown> };
  };
  await deps.startCheckout();
  return startWizardCardCheckoutMock.mock.calls[0]![0] as Record<string, unknown>;
}

describe('submitPaymentStep: Join waitlist (MYK9-2685)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    submitRegistrationCartCheckoutMock.mockResolvedValue({ kind: 'navigated' });
  });

  it.each([undefined, 'check', 'credit_card'] as const)(
    'hands the selected dogs to the cart checkout, nothing payable expected (picker %s)',
    async paymentMethod => {
      const { ctx } = waitlistContext({ paymentMethod });

      await expect(submitPaymentStep(ctx)).resolves.toBe(false);

      expect(submitRegistrationCartCheckoutMock).toHaveBeenCalledWith(
        expect.objectContaining({ classSelections: [SELECTIONS[0]] })
      );
      expect(await startCheckoutArgs()).toMatchObject({ nothingPayableExpected: true });
      expect(submitShowRegistrationMock).not.toHaveBeenCalled();
    }
  );

  it('retires the filed lines from the draft and refreshes her entries', async () => {
    const { ctx } = waitlistContext();

    await submitPaymentStep(ctx);

    expect(ctx.discardDraftsWithoutFinalSave).toHaveBeenCalledWith([
      { dogId: 'dog-1', classId: 'class-1' },
      { dogId: 'dog-1', classId: 'class-2' },
    ]);
    expect(ctx.invalidateOwnTodayEntries).toHaveBeenCalledTimes(1);
  });

  it('a card payment that opens Stripe still expects a payable line', async () => {
    submitRegistrationCartCheckoutMock.mockResolvedValue({ kind: 'redirecting' });
    const { ctx } = makeContextAndOrder({ paymentMethod: 'credit_card' });

    await expect(submitPaymentStep(ctx)).resolves.toBe(true);

    expect(await startCheckoutArgs()).toMatchObject({ nothingPayableExpected: false });
    expect(ctx.discardDraftsWithoutFinalSave).not.toHaveBeenCalled();
  });

  // MYK9-3795: wait-list requests are filed when Pay is tapped, before Stripe. The mounted
  // wizard retires exactly those lines through its own draft mechanism, so neither a cancelled
  // payment nor a later autosave brings them back; the unpaid lines stay.
  it('retires each saved wait-list line through the wizard draft as soon as it is saved', async () => {
    submitRegistrationCartCheckoutMock.mockResolvedValue({ kind: 'redirecting' });
    const { ctx } = makeContextAndOrder({ paymentMethod: 'credit_card' });

    await submitPaymentStep(ctx);
    const { onWaitlistSaved } = (await startCheckoutArgs()) as {
      onWaitlistSaved: (saved: { dog_id: string; class_id: string }[]) => void;
    };
    onWaitlistSaved([{ dog_id: 'dog-1', class_id: 'class-full' }]);

    expect(ctx.discardDraftsWithoutFinalSave).toHaveBeenCalledTimes(1);
    expect(ctx.discardDraftsWithoutFinalSave).toHaveBeenCalledWith([
      { dogId: 'dog-1', classId: 'class-full' },
    ]);
  });

  it('keeps a staff entry on the entry RPC with its method', async () => {
    submitShowRegistrationMock.mockResolvedValue({ aborted: true });
    const { ctx } = waitlistContext({ currentWorkflowMode: 'secretary_new' });

    await submitPaymentStep(ctx);

    expect(submitRegistrationCartCheckoutMock).not.toHaveBeenCalled();
    expect(submitShowRegistrationMock).toHaveBeenCalledWith(
      expect.objectContaining({ paymentMethod: 'check' })
    );
  });

  it('a spot that opened keeps her on Payment, re-reads availability and says why', async () => {
    const message =
      'Good news: a spot opened in Container Novice A, so it is no longer a waitlist request. Nothing was entered. Check the price and choose how to pay, or remove the class.';
    submitRegistrationCartCheckoutMock.mockRejectedValueOnce(new WaitlistSpotOpenedError(message));
    const refreshCapacity = vi.fn();
    const { ctx } = waitlistContext({ refreshCapacity });

    await submitPaymentStep(ctx);

    expect(refreshCapacity).toHaveBeenCalledTimes(1);
    expect(notificationWarningMock).toHaveBeenCalledWith(
      message,
      expect.objectContaining({ duration: Infinity })
    );
    expect(notificationErrorMock).not.toHaveBeenCalled();
    expect(ctx.setCurrentStep).not.toHaveBeenCalled();
    expect(ctx.discardDraftsWithoutFinalSave).not.toHaveBeenCalled();
  });

  it('any other failure says the waitlist request was not sent, never a checkout failure', async () => {
    submitRegistrationCartCheckoutMock.mockRejectedValueOnce(new Error('network down'));
    const { ctx } = waitlistContext({ paymentMethod: 'credit_card' });

    await submitPaymentStep(ctx);

    expect(notificationErrorMock).toHaveBeenCalledWith(ENTRY_SUBMIT_FAILED.waitlistJoin);
    expect(ctx.discardDraftsWithoutFinalSave).not.toHaveBeenCalled();
  });
});
