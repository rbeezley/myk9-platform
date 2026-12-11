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
const handOffStaffCardMock = vi.hoisted(() => vi.fn());
const sendSubmittedEntryEmailMock = vi.hoisted(() => vi.fn());

vi.mock('./staffCardHandoff', () => ({ handOffStaffCard: handOffStaffCardMock }));
vi.mock('./sendSubmittedEntryEmail', async importOriginal => ({
  ...(await importOriginal<typeof import('./sendSubmittedEntryEmail')>()),
  sendSubmittedEntryEmail: sendSubmittedEntryEmailMock,
}));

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
import { STAFF_CARD_MAX_ENTRIES, STAFF_CARD_TOO_MANY_MESSAGE } from './staffCardSubmitGuard';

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
    handOffStaffCardMock.mockResolvedValue({ kind: 'nothingDue' });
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

  // MYK9-2931 (owner decision 2026-12-11): staff take a card on the owner's behalf. The entry is
  // filed pending under the owner and the card is taken through a payment link afterwards; the
  // cart (which runs under the signed-in secretary) is never used for it.
  it('files a staff card entry through the organizer submit, never the cart', async () => {
    const { ctx } = makeContextAndOrder({
      currentWorkflowMode: 'secretary_new',
      paymentMethod: 'credit_card',
    });

    await submitPaymentStep(ctx);

    expect(submitRegistrationCartCheckoutMock).not.toHaveBeenCalled();
    expect(submitShowRegistrationMock).toHaveBeenCalledWith(
      expect.objectContaining({ paymentMethod: 'credit_card', submissionSource: 'organizer' })
    );
    expect(ctx.markStepComplete).toHaveBeenCalledWith(ctx.currentStep);
  });

  // MYK9-2931 (owner decision: as frictionless and as like the exhibitor as possible): the one
  // press saves the entry and goes straight to Stripe's card page, in this tab.
  describe('the staff card handoff', () => {
    const createdOutcome = {
      dogId: 'dog-1',
      classId: 'class-1',
      outcome: 'created' as const,
      entryId: 'entry-1',
      waitlistEntryId: null,
      feeCents: 2500,
      capacityOverride: false,
    };
    beforeEach(() => {
      submitShowRegistrationMock.mockResolvedValue({
        aborted: false,
        registrationNumber: 'REG-1',
        dbRegistrationId: 'form-1',
        armbandAssignments: [],
        armbandFailures: [],
        entryOutcomes: [createdOutcome],
        createdEntryOutcomes: [createdOutcome],
      });
    });

    it('leaves for Stripe from the save press, on the receipt step, holding the latch and sending no email', async () => {
      handOffStaffCardMock.mockResolvedValue({ kind: 'redirecting' });
      const { ctx } = makeContextAndOrder({
        currentWorkflowMode: 'secretary_new',
        paymentMethod: 'credit_card',
      });

      await expect(submitPaymentStep(ctx)).resolves.toBe(true);

      expect(handOffStaffCardMock).toHaveBeenCalledWith(
        expect.objectContaining({
          showId: 'show-1',
          formId: 'form-1',
          created: [createdOutcome],
        })
      );
      expect(ctx.discardDraftsWithoutFinalSave).toHaveBeenCalled();
      // agy PR 5115: Back from Stripe lands on the receipt (its card panel), not the filed step.
      expect(ctx.markStepComplete).toHaveBeenCalledWith(ctx.currentStep);
      expect(ctx.setCurrentStep).toHaveBeenCalled();
      expect(ctx.setIsSubmitting).not.toHaveBeenCalledWith(false);
      expect(sendSubmittedEntryEmailMock).not.toHaveBeenCalled();
    });

    it('shows the receipt with what the form owes when the card page was not opened', async () => {
      const outcome = { formId: 'form-1', owedCents: 500, cardNotOpened: true };
      handOffStaffCardMock.mockResolvedValue({ kind: 'notOpened', outcome });
      const setDeskFormOutcome = vi.fn();
      const { ctx } = makeContextAndOrder({
        currentWorkflowMode: 'secretary_new',
        paymentMethod: 'credit_card',
        setDeskFormOutcome,
      });

      await expect(submitPaymentStep(ctx)).resolves.toBe(false);

      expect(setDeskFormOutcome).toHaveBeenLastCalledWith(outcome);
      expect(ctx.markStepComplete).toHaveBeenCalledWith(ctx.currentStep);
    });

    it('shows the receipt and says why when no link was made', async () => {
      handOffStaffCardMock.mockResolvedValue({ kind: 'failed', message: 'No link was made.' });
      const { ctx } = makeContextAndOrder({
        currentWorkflowMode: 'secretary_new',
        paymentMethod: 'credit_card',
      });

      await submitPaymentStep(ctx);

      expect(notificationErrorMock).toHaveBeenCalledWith('No link was made.');
      expect(ctx.markStepComplete).toHaveBeenCalledWith(ctx.currentStep);
    });

    it('still sends the submission receipt for a staff check entry', async () => {
      const { ctx } = makeContextAndOrder({
        currentWorkflowMode: 'secretary_new',
        paymentMethod: 'check',
      });

      await submitPaymentStep(ctx);

      expect(handOffStaffCardMock).not.toHaveBeenCalled();
      expect(sendSubmittedEntryEmailMock).toHaveBeenCalledWith(
        'form-1',
        ['entry-1'],
        'secretary_new'
      );
    });
  });

  it('refuses a staff card for more class entries than one card page covers', async () => {
    const { ctx } = makeContextAndOrder({
      currentWorkflowMode: 'secretary_new',
      paymentMethod: 'credit_card',
      classSelections: [
        {
          dogId: 'dog-1',
          trialId: 'trial-1',
          selectedClasses: Array.from({ length: STAFF_CARD_MAX_ENTRIES + 1 }, (_, i) => ({
            classId: `class-${i}`,
          })),
        },
      ],
    });

    await submitPaymentStep(ctx);

    expect(submitShowRegistrationMock).not.toHaveBeenCalled();
    expect(notificationErrorMock).toHaveBeenCalledWith(STAFF_CARD_TOO_MANY_MESSAGE);
  });

  it('refuses a staff card on the late entry, which is saved on this device first', async () => {
    const { ctx } = makeContextAndOrder({
      isLateEntryMode: true,
      currentWorkflowMode: 'secretary_new',
      paymentMethod: 'credit_card',
    });

    await submitPaymentStep(ctx);

    expect(submitRegistrationCartCheckoutMock).not.toHaveBeenCalled();
    expect(submitShowRegistrationMock).not.toHaveBeenCalled();
    expect(submitOfflineLateEntryMock).not.toHaveBeenCalled();
    expect(notificationErrorMock).toHaveBeenCalledWith(
      'A card cannot be taken for a late entry here. Record it as check or cash, or save the entry and take the card from Entries.'
    );
  });

  // MYK9-2930: a desk method restored from an older draft never submits from the exhibitor page.
  it.each(['waived', 'secretary_paid', 'group_payment', 'form_money'] as const)(
    'refuses %s from the exhibitor page before writing anything',
    async method => {
      const { ctx } = makeContextAndOrder({
        currentWorkflowMode: 'exhibitor',
        paymentMethod: method,
      });

      await submitPaymentStep(ctx);

      expect(submitShowRegistrationMock).not.toHaveBeenCalled();
      expect(submitRegistrationCartCheckoutMock).not.toHaveBeenCalled();
      expect(notificationErrorMock).toHaveBeenCalledWith(
        'Choose how you will pay for this entry, then submit again.'
      );
    }
  );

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
