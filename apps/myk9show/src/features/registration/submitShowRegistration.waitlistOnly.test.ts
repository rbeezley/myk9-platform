/**
 * MYK9-2685: the exhibitor's "Join waitlist" submits with no payment method, carries its
 * waitlist-only intent to the RPC, and never names a channel, whatever the picker held.
 */
import { describe, expect, it, vi } from 'vitest';
import { submitShowRegistration } from './submitShowRegistration';
import type { SubmitShowRegistrationParams } from './submitShowRegistration';
import type { PaymentMethod } from '@/types/show-registration-types';

function makeParams(
  paymentMethod: PaymentMethod | undefined,
  waitlistOnly: boolean
): SubmitShowRegistrationParams {
  return {
    showId: 'show-1',
    userId: 'user-1',
    registrationId: 'local-reg-1',
    ownerResolution: { ok: true, ownerId: 'owner-1' },
    paymentMethod,
    classSelections: [
      {
        dogId: 'dog-1',
        trialId: 'trial-1',
        selectedClasses: [{ classId: 'class-1', jumpHeight: '16' }],
      },
    ],
    handlerAssignments: {},
    classes: [{ id: 'class-1', entryFee: 30 }],
    showFeeInfo: { preEntryFee: '30', dayOfShowFee: '35', startDate: '2026-05-01' },
    submissionSource: 'self_service',
    canAssignArmbands: false,
    waitlistOnly,
    deps: {
      submitRegistration: vi.fn().mockResolvedValue(undefined),
      createShowRegistration: vi.fn().mockResolvedValue({
        data: { id: 'db-reg-1', confirmationNumber: 'MK9-000001' },
        error: null,
      }),
      submitShowEntries: vi.fn().mockResolvedValue({
        entries: [],
        outcomes: [
          {
            dogId: 'dog-1',
            classId: 'class-1',
            outcome: 'waitlisted',
            entryId: null,
            waitlistEntryId: 'wait-1',
            waitlistPosition: 2,
            feeCents: 0,
            capacityOverride: false,
          },
        ],
        registrationId: 'db-reg-1',
        submissionId: 'submission-1',
      }),
      claimNextArmband: vi.fn(),
      createSubmissionId: () => 'submission-1',
    },
  };
}

describe('a waitlist-only submit (MYK9-2685)', () => {
  it.each([undefined, 'check', 'credit_card'] as const)(
    'needs no payment method and sends none (picker held %s)',
    async paymentMethod => {
      const params = makeParams(paymentMethod, true);

      await expect(submitShowRegistration(params)).resolves.toMatchObject({ aborted: false });

      expect(params.deps.submitShowEntries).toHaveBeenCalledWith(
        expect.objectContaining({
          paymentMethod: null,
          waitlistOnly: true,
          entries: [expect.objectContaining({ paymentMethod: null })],
        })
      );
      expect(vi.mocked(params.deps.submitShowEntries!).mock.calls[0]![0]).not.toHaveProperty(
        'payment'
      );
    }
  );

  it('still requires a method when the selection is not waitlist-only', async () => {
    const params = makeParams(undefined, false);

    await expect(submitShowRegistration(params)).rejects.toThrow('Payment method is required');
    expect(params.deps.submitShowEntries).not.toHaveBeenCalled();
  });

  it('sends no waitlist-only intent on an ordinary submit', async () => {
    const params = makeParams('check', false);

    await submitShowRegistration(params);

    expect(vi.mocked(params.deps.submitShowEntries!).mock.calls[0]![0]).not.toHaveProperty(
      'waitlistOnly'
    );
  });
});
