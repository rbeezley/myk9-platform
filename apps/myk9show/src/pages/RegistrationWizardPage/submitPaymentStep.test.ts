import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { submitPaymentStep } from './submitPaymentStep';
import { PaymentStatus } from '@/types/show-registration-types';
import { ENTRY_SUBMIT_FAILED, PlainEntryError } from '@/features/registration/entrySubmitErrorCopy';
import {
  CAPACITY_UNREADABLE,
  SHOW_ENTRIES_UNREADABLE,
  STRUCTURE_NOT_LOADED,
} from '@/features/registration/offlineLateEntryCopy';
import { ShowEntriesNotSyncedError } from '@/services/database/entries/requireShowEntriesSynced';

const submitShowRegistrationMock = vi.hoisted(() => vi.fn());
const submitRegistrationCartCheckoutMock = vi.hoisted(() => vi.fn());
const submitOfflineLateEntryMock = vi.hoisted(() => vi.fn());
const notificationErrorMock = vi.hoisted(() => vi.fn());
const notificationWarningMock = vi.hoisted(() => vi.fn());

vi.mock('@/features/registration/submitShowRegistration', () => ({
  submitShowRegistration: submitShowRegistrationMock,
}));

vi.mock('@/features/registration/registrationCartCheckout', () => ({
  submitRegistrationCartCheckout: submitRegistrationCartCheckoutMock,
}));

vi.mock('@/features/registration/submitOfflineLateEntry', () => ({
  submitOfflineLateEntry: submitOfflineLateEntryMock,
}));

vi.mock('@/lib/notifications', () => ({
  notifications: {
    error: notificationErrorMock,
    warning: notificationWarningMock,
  },
}));

import { makeContextAndOrder } from './submitPaymentStep.testHelpers';

describe('submitPaymentStep', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    submitShowRegistrationMock.mockResolvedValue({
      aborted: false,
      registrationNumber: 'REG-1',
      armbandAssignments: [],
      armbandFailures: [],
    });
    submitRegistrationCartCheckoutMock.mockResolvedValue({ kind: 'redirecting' });
    submitOfflineLateEntryMock.mockResolvedValue({
      armbandAssignments: [{ dogId: 'dog-1', armband: '13' }],
      entryIds: ['entry-1'],
      entryOutcomes: [
        {
          dogId: 'dog-1',
          classId: 'class-1',
          outcome: 'created',
          entryId: 'entry-1',
          waitlistEntryId: null,
          feeCents: 2500,
          capacityOverride: true,
        },
      ],
    });
  });

  it('a 409 hand-off says what changed over /cart and releases Pay (MYK9-1964)', async () => {
    const message =
      'A class you picked has closed or filled since you added it. Review your entry and try again.';
    submitRegistrationCartCheckoutMock.mockResolvedValue({ kind: 'reviewOnCart', message });
    const { ctx } = makeContextAndOrder({ paymentMethod: 'credit_card' });

    await expect(submitPaymentStep(ctx)).resolves.toBe(false);
    expect(notificationWarningMock).toHaveBeenCalledWith(message);
    expect(notificationErrorMock).not.toHaveBeenCalled();
    expect(ctx.setIsSubmitting).toHaveBeenLastCalledWith(false);
  });

  // MYK9-2685: "Join waitlist" takes the entry RPC with no method, never the card checkout,
  // whatever method the picker held.
  it.each([undefined, 'check', 'credit_card'] as const)(
    'files an exhibitor waitlist-only selection through the entry RPC with no method (picker %s)',
    async paymentMethod => {
      const { ctx } = makeContextAndOrder({ paymentMethod, waitlistOnly: true });

      await submitPaymentStep(ctx);

      expect(submitRegistrationCartCheckoutMock).not.toHaveBeenCalled();
      expect(submitShowRegistrationMock).toHaveBeenCalledWith(
        expect.objectContaining({ paymentMethod: undefined, waitlistOnly: true })
      );
      expect(ctx.setCurrentStep).toHaveBeenCalledTimes(1);
    }
  );

  it('keeps a staff waitlist-only entry on its method', async () => {
    const { ctx } = makeContextAndOrder({
      paymentMethod: 'check',
      waitlistOnly: true,
      currentWorkflowMode: 'secretary_new',
    });

    await submitPaymentStep(ctx);

    expect(submitShowRegistrationMock).toHaveBeenCalledWith(
      expect.objectContaining({ paymentMethod: 'check', waitlistOnly: false })
    );
  });

  it('a spot that opened keeps her on Payment, re-reads availability and says why', async () => {
    const message =
      'Good news: a spot opened in Container Novice A, so it is no longer a waitlist request. Nothing was entered. Check the price and choose how to pay, or remove the class.';
    submitShowRegistrationMock.mockRejectedValueOnce(
      Object.assign(new Error(message), { code: 'waitlist_spot_opened' })
    );
    const refreshCapacity = vi.fn();
    const { ctx, order } = makeContextAndOrder({ waitlistOnly: true, refreshCapacity });

    await submitPaymentStep(ctx);

    expect(refreshCapacity).toHaveBeenCalledTimes(1);
    expect(notificationWarningMock).toHaveBeenCalledWith(message, expect.anything());
    expect(notificationErrorMock).not.toHaveBeenCalled();
    expect(ctx.setCurrentStep).not.toHaveBeenCalled();
    expect(ctx.cart.clearCart).not.toHaveBeenCalled();
    expect(order).toEqual([]);
  });

  it('holds Pay busy while Stripe loads (MYK9-1964)', async () => {
    const { ctx } = makeContextAndOrder({ paymentMethod: 'credit_card' });

    await expect(submitPaymentStep(ctx)).resolves.toBe(true);
    expect(ctx.setIsSubmitting).not.toHaveBeenCalledWith(false);
  });

  it('leaves the wizard draft alone on the card path — the cart hand-off is not a filing', async () => {
    // MYK9-509: discarding here retired the exhibitor's selections before
    // Stripe had even loaded, so a cancelled checkout had nothing to resume.
    const { ctx } = makeContextAndOrder({
      paymentMethod: 'credit_card',
      classSelections: [
        { dogId: 'dog-1', trialId: 'trial-1', selectedClasses: [{ classId: 'class-1' }] },
        { dogId: 'dog-2', trialId: 'trial-1', selectedClasses: [] },
      ],
    });

    await submitPaymentStep(ctx);

    expect(submitRegistrationCartCheckoutMock).toHaveBeenCalledTimes(1);
    const [{ deps }] = submitRegistrationCartCheckoutMock.mock.calls[0];
    expect(deps).not.toHaveProperty('deleteDraft');
    expect(ctx.discardDraftsWithoutFinalSave).not.toHaveBeenCalled();
  });

  // MYK9-1518: the Receipt's entry blanks read this state; a dropped hand-off would
  // silently remove every download on an ordinary submission.
  it('hands an ordinary submission’s created entries to the Receipt step', async () => {
    const created = {
      dogId: 'dog-1',
      classId: 'class-1',
      outcome: 'created' as const,
      entryId: 'entry-1',
      waitlistEntryId: null,
      feeCents: 2500,
      capacityOverride: false,
    };
    submitShowRegistrationMock.mockResolvedValue({
      aborted: false,
      registrationNumber: 'REG-1',
      armbandAssignments: [],
      armbandFailures: [],
      createdEntryOutcomes: [created],
    });
    const { ctx } = makeContextAndOrder();

    await submitPaymentStep(ctx);

    expect(ctx.setEntryOutcomes).toHaveBeenCalledWith([]);
    expect(ctx.setCreatedEntryOutcomes).toHaveBeenCalledWith([created]);
  });

  it('keeps denied dogs while clearing only successful submission outcomes', async () => {
    submitShowRegistrationMock.mockResolvedValue({
      aborted: false,
      registrationNumber: 'REG-1',
      armbandAssignments: [],
      armbandFailures: [],
      entryOutcomes: [
        { dogId: 'dog-1', classId: 'class-1', outcome: 'created' },
        { dogId: 'dog-2', classId: 'class-2', outcome: 'denied' },
      ],
    });
    const { ctx } = makeContextAndOrder({
      classSelections: [
        { dogId: 'dog-1', trialId: 'trial-1', selectedClasses: [{ classId: 'class-1' }] },
        { dogId: 'dog-2', trialId: 'trial-1', selectedClasses: [{ classId: 'class-2' }] },
      ],
    });

    await submitPaymentStep(ctx);

    expect(ctx.discardDraftsWithoutFinalSave).toHaveBeenCalledWith([
      { dogId: 'dog-1', classId: 'class-1' },
    ]);
  });

  it('preserves a denied class when another class for the same dog was filed', async () => {
    submitShowRegistrationMock.mockResolvedValue({
      aborted: false,
      registrationNumber: 'REG-1',
      armbandAssignments: [],
      armbandFailures: [],
      entryOutcomes: [
        { dogId: 'dog-1', classId: 'class-1', outcome: 'created' },
        { dogId: 'dog-1', classId: 'class-2', outcome: 'denied' },
      ],
    });
    const { ctx } = makeContextAndOrder({
      classSelections: [
        {
          dogId: 'dog-1',
          trialId: 'trial-1',
          selectedClasses: [{ classId: 'class-1' }, { classId: 'class-2' }],
        },
      ],
    });

    await submitPaymentStep(ctx);

    expect(ctx.discardDraftsWithoutFinalSave).toHaveBeenCalledWith([
      { dogId: 'dog-1', classId: 'class-1' },
    ]);
  });

  it('keeps an ambiguous dog/class pair when one trial was denied', async () => {
    submitShowRegistrationMock.mockResolvedValue({
      aborted: false,
      registrationNumber: 'REG-1',
      armbandAssignments: [],
      armbandFailures: [],
      entryOutcomes: [
        { dogId: 'dog-1', classId: 'class-1', outcome: 'created' },
        { dogId: 'dog-1', classId: 'class-1', outcome: 'denied' },
      ],
    });
    const { ctx } = makeContextAndOrder({
      classSelections: [
        { dogId: 'dog-1', trialId: 'trial-1', selectedClasses: [{ classId: 'class-1' }] },
        { dogId: 'dog-1', trialId: 'trial-2', selectedClasses: [{ classId: 'class-1' }] },
      ],
    });

    await submitPaymentStep(ctx);

    expect(ctx.discardDraftsWithoutFinalSave).toHaveBeenCalledWith([]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('clears non-card cart lines after submit success and before sync', async () => {
    const { ctx, order } = makeContextAndOrder();

    await submitPaymentStep(ctx);

    expect(submitShowRegistrationMock).toHaveBeenCalledTimes(1);
    expect(ctx.cart.clearCart).toHaveBeenCalledTimes(1);
    expect(order).toEqual(['clearCart', 'triggerSync']);
  });

  it('refreshes the exhibitor account-today cache after their own online filing, not staff filing or failure', async () => {
    const own = makeContextAndOrder();
    await submitPaymentStep(own.ctx);
    expect(own.ctx.invalidateOwnTodayEntries).toHaveBeenCalledTimes(1);

    const staff = makeContextAndOrder({ currentWorkflowMode: 'secretary_new' });
    await submitPaymentStep(staff.ctx);
    expect(staff.ctx.invalidateOwnTodayEntries).not.toHaveBeenCalled();

    const failed = makeContextAndOrder();
    submitShowRegistrationMock.mockRejectedValueOnce(new Error('boom'));
    await submitPaymentStep(failed.ctx);
    expect(failed.ctx.invalidateOwnTodayEntries).not.toHaveBeenCalled();
  });

  it('keeps the cart and the payment step when submission fails', async () => {
    // MYK9-302: an enrollment insert failure must reach this catch path, not
    // present as a confirmation step with an empty registration and no cart.
    const { ctx, order } = makeContextAndOrder();
    submitShowRegistrationMock.mockRejectedValueOnce(
      new Error('permission denied for sequence registration_confirmation_seq')
    );

    await submitPaymentStep(ctx);

    expect(ctx.cart.clearCart).not.toHaveBeenCalled();
    expect(ctx.markStepComplete).not.toHaveBeenCalled();
    expect(ctx.setCurrentStep).not.toHaveBeenCalled();
    expect(order).toEqual([]);
    expect(ctx.updateShowRegistration).toHaveBeenCalledWith('registration-1', {
      status: 'draft',
    });
    // MYK9-1823: the database text goes to the log, never the toast.
    expect(notificationErrorMock).toHaveBeenCalledWith(ENTRY_SUBMIT_FAILED.exhibitorSubmit);
    expect(notificationErrorMock).not.toHaveBeenCalledWith(
      'permission denied for sequence registration_confirmation_seq'
    );
  });

  it('rejects stale on-behalf card checkout state before Stripe handoff', async () => {
    const { ctx } = makeContextAndOrder({
      currentWorkflowMode: 'secretary_new',
      paymentMethod: 'credit_card',
    });

    await submitPaymentStep(ctx);

    expect(submitRegistrationCartCheckoutMock).not.toHaveBeenCalled();
    expect(submitShowRegistrationMock).not.toHaveBeenCalled();
    expect(ctx.updateShowRegistration).toHaveBeenCalledWith('registration-1', {
      status: 'draft',
    });
    expect(notificationErrorMock).toHaveBeenCalledWith(
      'Online card checkout is only available when an exhibitor pays for their own entries. For on-behalf entries, record the payment as check, cash, or mark it as paid.'
    );
  });

  it('blocks non-late submissions after entries close before writing entries', async () => {
    const { ctx } = makeContextAndOrder({
      showFeeInfo: {
        preEntryFee: '25',
        startDate: '2026-08-01',
        entryCloseDate: '2020-01-01',
      },
    });

    await submitPaymentStep(ctx);

    expect(submitShowRegistrationMock).not.toHaveBeenCalled();
    expect(ctx.cart.clearCart).not.toHaveBeenCalled();
    expect(notificationErrorMock).toHaveBeenCalledWith(
      'Entries are closed for this show. Contact the show secretary for late-entry help.'
    );
  });

  describe('stored entry window times at submit (MYK9-2687)', () => {
    const timedFeeInfo = {
      preEntryFee: '25',
      startDate: '2026-12-20',
      entryOpenDate: '2026-12-05',
      entryOpenTime: '08:00',
      entryCloseDate: '2026-12-19',
      entryCloseTime: '17:00',
      entryWindowTimezone: 'America/Chicago',
    };

    afterEach(() => {
      vi.useRealTimers();
    });

    it('refuses at 5:01 PM on a 5:00 PM close', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-19T23:01:00Z'));
      const { ctx } = makeContextAndOrder({ showFeeInfo: timedFeeInfo });

      await submitPaymentStep(ctx);

      expect(submitShowRegistrationMock).not.toHaveBeenCalled();
      expect(notificationErrorMock).toHaveBeenCalledWith(
        'Entries are closed for this show. Contact the show secretary for late-entry help.'
      );
    });

    it('allows at 4:59 PM on a 5:00 PM close', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-19T22:59:00Z'));
      const { ctx } = makeContextAndOrder({ showFeeInfo: timedFeeInfo });

      await submitPaymentStep(ctx);

      expect(notificationErrorMock).not.toHaveBeenCalled();
    });

    it('refuses before the 8:00 AM opening', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-05T13:59:00Z'));
      const { ctx } = makeContextAndOrder({ showFeeInfo: timedFeeInfo });

      await submitPaymentStep(ctx);

      expect(notificationErrorMock).toHaveBeenCalledWith(
        'Entries open December 5 at 8:00 AM CST. Check back then.'
      );
    });
  });

  it('blocks before open using the show timezone, not the browser day', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-10T04:30:00.000Z'));
    const { ctx } = makeContextAndOrder({
      showFeeInfo: {
        preEntryFee: '25',
        startDate: '2026-08-01',
        entryOpenDate: '2026-07-10',
        entryCloseDate: '2026-07-20',
        entryWindowTimezone: 'America/Los_Angeles',
      },
    });

    await submitPaymentStep(ctx);

    expect(submitRegistrationCartCheckoutMock).not.toHaveBeenCalled();
    expect(submitShowRegistrationMock).not.toHaveBeenCalled();
    expect(ctx.cart.clearCart).not.toHaveBeenCalled();
    expect(notificationErrorMock).toHaveBeenCalledWith(
      'Entries have not opened yet for this show. Check back on the entry open date.'
    );
  });

  it('allows secretary late-entry mode after entries close', async () => {
    const { ctx } = makeContextAndOrder({
      isLateEntryMode: true,
      currentWorkflowMode: 'secretary_new',
      paymentMethod: 'secretary_paid',
      showFeeInfo: {
        preEntryFee: '25',
        startDate: '2026-08-01',
        entryCloseDate: '2020-01-01',
      },
    });

    await submitPaymentStep(ctx);

    expect(submitOfflineLateEntryMock).toHaveBeenCalledTimes(1);
    expect(submitShowRegistrationMock).not.toHaveBeenCalled();
    expect(ctx.cart.clearCart).toHaveBeenCalledTimes(1);
  });

  it('routes staff late-entry non-card payment through offline replicated entry submission', async () => {
    submitShowRegistrationMock.mockRejectedValue(new Error('Supabase unavailable'));
    const { ctx, order } = makeContextAndOrder({
      isLateEntryMode: true,
      currentWorkflowMode: 'secretary_new',
      paymentMethod: 'cash',
      paymentStatus: PaymentStatus.PAID_BY_CASH,
      classSelections: [
        {
          dogId: 'dog-1',
          trialId: 'trial-1',
          selectedClasses: [{ classId: 'class-1' }],
        },
      ],
    });

    await submitPaymentStep(ctx);

    expect(submitOfflineLateEntryMock).toHaveBeenCalledWith(
      expect.objectContaining({
        showId: 'show-1',
        paymentMethod: 'cash',
        paymentStatus: PaymentStatus.PAID_BY_CASH,
        classSelections: ctx.classSelections,
      })
    );
    expect(submitShowRegistrationMock).not.toHaveBeenCalled();
    expect(ctx.setRegistrationNumber).toHaveBeenCalledWith('LOCAL-ENTRY1');
    expect(ctx.setArmbandAssignments).toHaveBeenCalledWith([{ dogId: 'dog-1', armband: '13' }]);
    expect(ctx.setEntryOutcomes).toHaveBeenCalledWith([
      expect.objectContaining({ capacityOverride: true, outcome: 'created' }),
    ]);
    expect(order).toEqual(['clearCart', 'triggerSync']);
    // MYK9-1930: the same pass uploads the entry and pulls the show's entries back, so the
    // entry form the server gave it reaches this device.
    expect(ctx.triggerSync).toHaveBeenCalledWith([{ name: 'entries', scopeId: 'show-1' }]);
    expect(ctx.markStepComplete).toHaveBeenCalledWith(ctx.currentStep);
  });

  describe('the toast never shows raw error text (MYK9-1823)', () => {
    it.each([
      [
        'card checkout',
        { paymentMethod: 'credit_card' as const },
        submitRegistrationCartCheckoutMock,
        'cardCheckout' as const,
      ],
      [
        'an organizer submit',
        { currentWorkflowMode: 'secretary_new' as const },
        submitShowRegistrationMock,
        'organizerSubmit' as const,
      ],
      [
        'an offline late entry',
        { currentWorkflowMode: 'secretary_new' as const, isLateEntryMode: true },
        submitOfflineLateEntryMock,
        'organizerSubmit' as const,
      ],
    ])('shows the fixed sentence for %s', async (_label, overrides, failingStep, path) => {
      const raw = 'Failed to add entry';
      failingStep.mockRejectedValueOnce(new Error(raw));
      const { ctx } = makeContextAndOrder(overrides);
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        await submitPaymentStep(ctx);

        expect(notificationErrorMock).toHaveBeenCalledWith(ENTRY_SUBMIT_FAILED[path]);
        expect(notificationErrorMock).not.toHaveBeenCalledWith(raw);
        // The raw failure still reaches the log.
        expect(consoleError).toHaveBeenCalledWith(
          'Registration payment submission failed:',
          expect.objectContaining({ message: raw })
        );
      } finally {
        consoleError.mockRestore();
      }
    });

    // The desk's offline late entry stops before anything is queued when this
    // device cannot read what it needs; its own sentence says what to do.
    it.each([
      Object.assign(new Error(CAPACITY_UNREADABLE), { name: 'ReplicaReadError' }),
      new Error(STRUCTURE_NOT_LOADED),
      Object.assign(new Error(SHOW_ENTRIES_UNREADABLE), { name: 'ReplicaReadError' }),
      new ShowEntriesNotSyncedError(),
    ])('shows the late entry sentence "$message" as it is', async failure => {
      submitOfflineLateEntryMock.mockRejectedValueOnce(failure);
      const { ctx } = makeContextAndOrder({ currentWorkflowMode: 'secretary_new' });
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        await submitPaymentStep({ ...ctx, isLateEntryMode: true });
      } finally {
        consoleError.mockRestore();
      }

      expect(notificationErrorMock).toHaveBeenCalledWith(failure.message);
    });

    it('shows a sentence the flow worded on purpose as it is', async () => {
      submitShowRegistrationMock.mockRejectedValueOnce(
        new PlainEntryError('Choose whether the payment was received as cash or check.')
      );
      const { ctx } = makeContextAndOrder();

      await submitPaymentStep(ctx);

      expect(notificationErrorMock).toHaveBeenCalledWith(
        'Choose whether the payment was received as cash or check.'
      );
    });
  });
});
