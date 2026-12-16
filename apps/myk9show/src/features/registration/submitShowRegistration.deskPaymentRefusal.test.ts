import { describe, expect, it, vi } from 'vitest';
import {
  submitShowRegistration,
  type SubmitShowRegistrationParams,
} from './submitShowRegistration';
import {
  DESK_PAYMENT_NOT_ALLOWED_MESSAGE,
  DESK_PAYMENT_RIGHT_UNRESOLVED_MESSAGE,
  entrySubmitErrorMessage,
} from './entrySubmitErrorCopy';

// MYK9-2656: a held paid-at-desk method from a resumed draft meets a caller who may not record
// money. The wizard path with no existing form must refuse before any write.
function makeParams(overrides: Partial<SubmitShowRegistrationParams> = {}) {
  const submitRegistration = vi.fn().mockResolvedValue(undefined);
  const createShowRegistration = vi.fn().mockResolvedValue({
    data: { id: 'db-reg-1', confirmationNumber: 'MK9-000001' },
    error: null,
  });
  const submitShowEntries = vi.fn();
  const params: SubmitShowRegistrationParams = {
    showId: 'show-1',
    userId: 'user-1',
    registrationId: 'local-reg-1',
    ownerResolution: { ok: true, ownerId: 'owner-1' },
    paymentMethod: 'group_payment',
    paymentDetails: {},
    classSelections: [
      {
        dogId: 'dog-1',
        trialId: 'trial-1',
        selectedClasses: [{ classId: 'class-1', jumpHeight: '16' }],
      },
    ],
    handlerAssignments: {
      'dog-1|class-1': { handlerId: 'handler-1', handlerName: 'Pat Handler', isOwner: false },
    },
    classes: [{ id: 'class-1' }],
    showFeeInfo: { preEntryFee: '25', dayOfShowFee: '30', startDate: '2026-05-01' },
    submissionSource: 'organizer',
    canRecordDeskPayment: false,
    deps: { submitRegistration, createShowRegistration, submitShowEntries },
    ...overrides,
  };
  return { params, submitRegistration, createShowRegistration, submitShowEntries };
}

describe('submitShowRegistration refuses a held desk payment from a caller who may not record money', () => {
  it.each([
    ['group_payment', {}],
    ['secretary_paid', { receivedMethod: 'cash' as const }],
  ] as const)(
    '%s: no enrollment, no entries, plain words',
    async (paymentMethod, paymentDetails) => {
      const { params, submitRegistration, createShowRegistration, submitShowEntries } = makeParams({
        paymentMethod,
        paymentDetails,
      });

      const failure = await submitShowRegistration(params).catch((error: unknown) => error);

      expect(createShowRegistration).not.toHaveBeenCalled();
      expect(submitShowEntries).not.toHaveBeenCalled();
      expect(submitRegistration).not.toHaveBeenCalled();
      expect(entrySubmitErrorMessage(failure, 'organizerSubmit')).toBe(
        DESK_PAYMENT_NOT_ALLOWED_MESSAGE
      );
    }
  );

  it('does not refuse a caller who may record money', async () => {
    const { params, createShowRegistration } = makeParams({
      canRecordDeskPayment: true,
      paymentDetails: { receivedMethod: 'check' },
    });
    params.deps.submitShowEntries = vi
      .fn()
      .mockResolvedValue({ entries: [], outcomes: [], registrationId: 'db-reg-1' });

    await submitShowRegistration(params);

    expect(createShowRegistration).toHaveBeenCalledTimes(1);
  });

  // Fails closed (owner, 2026-12-01): an unresolved right is refused before the enrollment.
  it('refuses while the right is unresolved: no enrollment, plain words', async () => {
    const { params, createShowRegistration, submitShowEntries } = makeParams({
      canRecordDeskPayment: undefined,
    });

    const failure = await submitShowRegistration(params).catch((error: unknown) => error);

    expect(createShowRegistration).not.toHaveBeenCalled();
    expect(submitShowEntries).not.toHaveBeenCalled();
    expect(entrySubmitErrorMessage(failure, 'organizerSubmit')).toBe(
      DESK_PAYMENT_RIGHT_UNRESOLVED_MESSAGE
    );
  });

  it('does not refuse a plain check with no payment record to send', async () => {
    const { params, createShowRegistration } = makeParams({
      paymentMethod: 'check',
      paymentDetails: { receivedMethod: 'cash' },
    });
    params.deps.submitShowEntries = vi
      .fn()
      .mockResolvedValue({ entries: [], outcomes: [], registrationId: 'db-reg-1' });

    await submitShowRegistration(params);

    expect(createShowRegistration).toHaveBeenCalledTimes(1);
  });

  it('does not refuse a $0 desk submission', async () => {
    const { params, createShowRegistration } = makeParams({
      showFeeInfo: { preEntryFee: '0', dayOfShowFee: '0', startDate: '2026-05-01' },
    });
    params.deps.submitShowEntries = vi
      .fn()
      .mockResolvedValue({ entries: [], outcomes: [], registrationId: 'db-reg-1' });

    await submitShowRegistration(params);

    expect(createShowRegistration).toHaveBeenCalledTimes(1);
  });
});
