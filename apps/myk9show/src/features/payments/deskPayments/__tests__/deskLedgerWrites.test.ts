import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  owner: 'sec-a' as string | null,
  hold: null as null | 'own' | 'other-account' | 'unknown',
  recordDeskPayment: vi.fn(),
  requestUpload: vi.fn(),
  toastError: vi.fn(),
  toastInfo: vi.fn(),
  toastWarning: vi.fn(),
}));

vi.mock('sonner', () => ({
  toast: { error: mocks.toastError, info: mocks.toastInfo, warning: mocks.toastWarning },
}));
vi.mock('@/services/replication/sharedMutationManager', () => ({
  mutationManager: { requestUpload: mocks.requestUpload },
}));
vi.mock('../sendDeskPayment', () => ({ recordDeskPayment: mocks.recordDeskPayment }));
vi.mock('../deskPaymentDevice', async importOriginal => ({
  ...(await importOriginal<typeof import('../deskPaymentDevice')>()),
  deviceAccount: () => mocks.owner,
  readDeskLedgerHold: async () => mocks.hold,
}));

import {
  DESK_PAYMENT_ACCOUNT_CHANGED,
  DESK_PAYMENT_KEPT,
  DESK_PAYMENT_STOPPED,
  recordTypedDeskPayment,
  withDeskLedgerHold,
} from '../deskLedgerWrites';
import { DESK_HOLD_MESSAGE } from '../deskPaymentDevice';

const payment = {
  kind: 'payment' as const,
  method: 'cash' as const,
  amount: 25,
  receivedOn: '2026-12-26',
  clientPaymentId: 'pay-1',
};

/** MYK9-2479: the ledger hook's typed payments and its held form-wide changes. */
describe('desk ledger writes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.owner = 'sec-a';
    mocks.hold = null;
  });

  it('captures the account at Save and passes it to the send', async () => {
    mocks.recordDeskPayment.mockResolvedValue({ kind: 'saved' });
    const onConfirmed = vi.fn();

    const outcome = await recordTypedDeskPayment({
      form: { enrollmentId: 'form-1', entryIds: [] },
      showId: 'show-1',
      payment,
      onConfirmed,
    });

    expect(outcome).toBe('saved');
    expect(mocks.recordDeskPayment).toHaveBeenCalledWith({
      form: { enrollmentId: 'form-1', entryIds: [] },
      showId: 'show-1',
      payment,
      onConfirmed,
      ownerId: 'sec-a',
    });
    expect(onConfirmed).toHaveBeenCalledTimes(1);
  });

  it('says a stopped payment needs attention instead of promising it sends on its own', async () => {
    mocks.recordDeskPayment.mockResolvedValue({ kind: 'stopped' });
    const outcome = await recordTypedDeskPayment({
      form: { enrollmentId: 'form-1', entryIds: [] },
      showId: 'show-1',
      payment,
      onConfirmed: vi.fn(),
    });
    expect(outcome).toBe('kept');
    expect(mocks.toastWarning).toHaveBeenCalledWith(DESK_PAYMENT_STOPPED);
    expect(mocks.toastInfo).not.toHaveBeenCalled();
    expect(mocks.requestUpload).not.toHaveBeenCalled();
  });

  it('records nothing when no sign-in is saved on the device', async () => {
    mocks.owner = null;
    const outcome = await recordTypedDeskPayment({
      form: { enrollmentId: 'form-1', entryIds: [] },
      showId: undefined,
      payment,
      onConfirmed: vi.fn(),
    });
    expect(outcome).toBe('failed');
    expect(mocks.recordDeskPayment).not.toHaveBeenCalled();
    expect(mocks.toastError).toHaveBeenCalledWith(DESK_PAYMENT_ACCOUNT_CHANGED);
  });

  it('says a kept payment is not confirmed and must not be recorded again', async () => {
    mocks.recordDeskPayment.mockResolvedValue({ kind: 'kept' });
    const onConfirmed = vi.fn();
    await expect(
      recordTypedDeskPayment({
        form: { enrollmentId: 'form-1', entryIds: [] },
        showId: undefined,
        payment,
        onConfirmed,
      })
    ).resolves.toBe('kept');
    expect(mocks.toastInfo).toHaveBeenCalledWith(DESK_PAYMENT_KEPT);
    expect(onConfirmed).not.toHaveBeenCalled();
  });

  it('words a proven refusal as the dialog always has', async () => {
    mocks.recordDeskPayment.mockResolvedValue({
      kind: 'refused',
      error: Object.assign(new Error('a payment amount must be greater than zero'), {
        code: '22023',
      }),
    });
    await expect(
      recordTypedDeskPayment({
        form: { enrollmentId: 'form-1', entryIds: [] },
        showId: undefined,
        payment,
        onConfirmed: vi.fn(),
      })
    ).resolves.toBe('failed');
    expect(mocks.toastError).toHaveBeenCalledWith(
      'Payment not recorded: a payment amount must be greater than zero'
    );
  });

  it.each(['own', 'other-account', 'unknown'] as const)(
    'holds a form-wide change while the device read says %s',
    async hold => {
      mocks.hold = hold;
      const write = vi.fn();
      await expect(
        withDeskLedgerHold({ enrollmentId: 'form-1', entryIds: [] }, write)
      ).resolves.toBe('failed');
      expect(write).not.toHaveBeenCalled();
      expect(mocks.toastError).toHaveBeenCalledWith(DESK_HOLD_MESSAGE[hold]);
    }
  );

  it('runs a form-wide change when nothing on the device holds it', async () => {
    const write = vi.fn().mockResolvedValue('saved');
    await expect(withDeskLedgerHold({ enrollmentId: 'form-1', entryIds: [] }, write)).resolves.toBe(
      'saved'
    );
    expect(write).toHaveBeenCalledTimes(1);
  });
});
