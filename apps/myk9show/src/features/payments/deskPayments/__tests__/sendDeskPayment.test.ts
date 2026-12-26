import { beforeEach, describe, expect, it, vi } from 'vitest';
import { onlineManager } from '@tanstack/react-query';
import { QueueOwnerChangedError } from '@myk9/replication';
import type { DevicePayment, TypedDeskPayment } from '../deskPaymentDevice';

const mocks = vi.hoisted(() => ({
  queueDeskPayment: vi.fn(),
  readDeskPaymentEntry: vi.fn(),
  announce: vi.fn(),
  sendRowNow: vi.fn(),
  discardFailedMutation: vi.fn(),
  ledgerHasClientPayment: vi.fn(),
  confirmed: vi.fn(),
}));

vi.mock('../deskPaymentDevice', () => ({
  DESK_PAYMENT_TABLE: 'show_payments',
  queueDeskPayment: mocks.queueDeskPayment,
  readDeskPaymentEntry: mocks.readDeskPaymentEntry,
  announceDeskPaymentsChanged: mocks.announce,
}));
vi.mock('../deskPaymentIds', () => ({ announceDeskPaymentConfirmed: mocks.confirmed }));
vi.mock('@/services/replication/sharedMutationManager', () => ({
  mutationManager: {
    sendRowNow: mocks.sendRowNow,
    discardFailedMutation: mocks.discardFailedMutation,
  },
}));
vi.mock('@/services/database/show-payments', () => ({
  ledgerHasClientPayment: mocks.ledgerHasClientPayment,
}));

import { checkRefusedPayment, recordDeskPayment, refusalText } from '../sendDeskPayment';

const payment: TypedDeskPayment = {
  kind: 'payment',
  method: 'cash',
  amount: 25,
  receivedOn: '2026-12-26',
  clientPaymentId: 'pay-1',
};

const input = {
  ownerId: 'sec-a',
  form: { enrollmentId: 'form-1', entryIds: [] },
  showId: 'show-1',
  payment,
  waitMs: 50,
};

function stopped(overrides: Partial<DevicePayment> = {}): DevicePayment {
  return {
    mutationId: 'm-1',
    clientPaymentId: 'pay-1',
    enrollmentId: 'form-1',
    entryId: undefined,
    entryNotSaved: false,
    showId: 'show-1',
    ownerId: 'sec-a',
    state: 'refused',
    errorCode: '22023',
    error: 'Non-retryable error: This show was deleted, so a payment cannot be recorded on it.',
    amount: 25,
    method: 'cash',
    receivedOn: '2026-12-26',
    reference: null,
    ...overrides,
  };
}

/**
 * MYK9-2479: a typed desk payment is written on the device first and only the queue sends it. The
 * dialog waits for that one entry; a refusal is checked against the ledger before anything is
 * removed.
 */
describe('recordDeskPayment', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    onlineManager.setOnline(true);
    mocks.queueDeskPayment.mockResolvedValue('m-1');
    mocks.sendRowNow.mockResolvedValue([]);
    mocks.discardFailedMutation.mockResolvedValue('discarded');
  });

  it('offline, saves on the device and asks for no send', async () => {
    onlineManager.setOnline(false);
    await expect(recordDeskPayment(input)).resolves.toEqual({ kind: 'kept' });
    expect(mocks.queueDeskPayment).toHaveBeenCalledWith(input);
    expect(mocks.sendRowNow).not.toHaveBeenCalled();
  });

  it('writes on the device before the send is asked for', async () => {
    const order: string[] = [];
    mocks.queueDeskPayment.mockImplementation(async () => {
      order.push('queue');
      return 'm-1';
    });
    mocks.sendRowNow.mockImplementation(async () => {
      order.push('send');
      return [];
    });
    mocks.readDeskPaymentEntry.mockResolvedValue({ state: 'gone' });

    await expect(recordDeskPayment(input)).resolves.toEqual({ kind: 'saved' });
    expect(order).toEqual(['queue', 'send']);
    expect(mocks.sendRowNow).toHaveBeenCalledWith('show_payments', 'pay-1');
  });

  it('reports a changed account and sends nothing', async () => {
    mocks.queueDeskPayment.mockRejectedValue(new QueueOwnerChangedError());
    await expect(recordDeskPayment(input)).resolves.toEqual({ kind: 'account-changed' });
    expect(mocks.sendRowNow).not.toHaveBeenCalled();
  });

  it('reports a device that could not save it', async () => {
    mocks.queueDeskPayment.mockRejectedValue(new Error('QuotaExceededError'));
    await expect(recordDeskPayment(input)).resolves.toEqual({ kind: 'not-saved' });
  });

  it('keeps it on the device when no outcome comes in time', async () => {
    mocks.readDeskPaymentEntry.mockResolvedValue({ state: 'waiting' });
    await expect(recordDeskPayment(input)).resolves.toEqual({ kind: 'kept' });
    expect(mocks.discardFailedMutation).not.toHaveBeenCalled();
  });

  it('removes a 22023 refusal the ledger does not hold, and says why', async () => {
    mocks.readDeskPaymentEntry.mockResolvedValue({ state: 'failed', payment: stopped() });
    mocks.ledgerHasClientPayment.mockResolvedValue(false);

    const outcome = await recordDeskPayment(input);

    expect(outcome.kind).toBe('refused');
    if (outcome.kind !== 'refused') throw new Error('expected a refusal');
    expect(outcome.error.code).toBe('22023');
    expect(outcome.error.message).toBe(
      'This show was deleted, so a payment cannot be recorded on it.'
    );
    expect(mocks.ledgerHasClientPayment).toHaveBeenCalledWith('pay-1');
    expect(mocks.discardFailedMutation).toHaveBeenCalledWith('m-1');
  });

  it('settles a refused resend the ledger already holds as recorded', async () => {
    mocks.readDeskPaymentEntry.mockResolvedValue({ state: 'failed', payment: stopped() });
    mocks.ledgerHasClientPayment.mockResolvedValue(true);

    await expect(recordDeskPayment(input)).resolves.toEqual({ kind: 'saved' });
    expect(mocks.discardFailedMutation).toHaveBeenCalledWith('m-1');
    // Settled where it is found, so the form's money is read again whichever screen is open.
    expect(mocks.confirmed).toHaveBeenCalledWith(stopped().enrollmentId, 'pay-1');
  });

  it('keeps a refusal it cannot check against the ledger', async () => {
    mocks.readDeskPaymentEntry.mockResolvedValue({ state: 'failed', payment: stopped() });
    mocks.ledgerHasClientPayment.mockRejectedValue(new Error('Failed to fetch'));

    await expect(recordDeskPayment(input)).resolves.toEqual({ kind: 'stopped' });
    expect(mocks.discardFailedMutation).not.toHaveBeenCalled();
  });

  it('stops waiting on a ledger lookup that does not answer, and keeps the payment', async () => {
    mocks.readDeskPaymentEntry.mockResolvedValue({ state: 'failed', payment: stopped() });
    mocks.ledgerHasClientPayment.mockReturnValue(new Promise(() => undefined));

    const started = Date.now();
    await expect(recordDeskPayment(input)).resolves.toEqual({ kind: 'stopped' });
    expect(Date.now() - started).toBeLessThan(3_000);
    expect(mocks.discardFailedMutation).not.toHaveBeenCalled();
  });

  it('never removes a payment stopped for permission, whatever the ledger says', async () => {
    mocks.readDeskPaymentEntry.mockResolvedValue({
      state: 'failed',
      payment: stopped({ state: 'stopped', errorCode: '42501' }),
    });
    mocks.ledgerHasClientPayment.mockResolvedValue(false);

    await expect(recordDeskPayment(input)).resolves.toEqual({ kind: 'stopped' });
    expect(mocks.ledgerHasClientPayment).not.toHaveBeenCalled();
    expect(mocks.discardFailedMutation).not.toHaveBeenCalled();
  });
});

describe('checkRefusedPayment', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('answers unknown for a payment whose retries stopped', async () => {
    await expect(checkRefusedPayment(stopped({ state: 'stopped' }))).resolves.toBe('unknown');
    expect(mocks.ledgerHasClientPayment).not.toHaveBeenCalled();
  });

  it('strips the prefix the queue adds to a stopped write', () => {
    expect(refusalText('Max retries exceeded: timeout')).toBe('timeout');
  });
});
