import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  countKeptDeskPayments,
  forgetDeskPayment,
  countUnsentForForm,
  keepDeskPayment,
  listDeskPayments,
  type DeskPaymentRecord,
} from '../deskPaymentStore';
import {
  DESK_SEND_TIMEOUT_MS,
  onDeskPaymentRecorded,
  sendDeskPayment,
  sendOwnDeskPayments,
} from '../sendDeskPayment';

vi.mock('@/services/database/show-payments', () => ({ recordEnrollmentPayment: vi.fn() }));

const ANSWER = {
  id: 'enr-1',
  payment_status: 'pending',
  paid_amount: '25.00',
  payment_reference: null,
  refund_amount: null,
  refund_notes: null,
  refunded_at: null,
};

function keep(overrides: Partial<DeskPaymentRecord> = {}): DeskPaymentRecord {
  const base = {
    clientPaymentId: 'pay-1',
    ownerId: 'user-a',
    enrollmentId: 'enr-1',
    showId: 'show-1',
    method: 'cash' as const,
    amount: 25,
    receivedOn: '2026-12-12',
    reference: null,
    attempted: false,
    ...overrides,
  };
  keepDeskPayment(base);
  const kept = listDeskPayments().find(r => r.clientPaymentId === base.clientPaymentId);
  if (!kept) throw new Error('not kept');
  return kept;
}

const BOUND_CLIENT = { rpc: vi.fn() } as never;
const liveUserId = async () => ({ userId: 'user-a', client: BOUND_CLIENT });

function pgError(code: string, message: string) {
  return Object.assign(new Error(message), { code });
}

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

describe('sendDeskPayment', () => {
  it('sends the kept amount, method, date and its own id, never a NULL amount', async () => {
    const write = vi.fn().mockResolvedValue(ANSWER);
    const record = keep({ method: 'check', reference: '1042' });

    await sendDeskPayment(record, { write, session: liveUserId });

    expect(write).toHaveBeenCalledWith(
      'enr-1',
      {
        kind: 'payment',
        method: 'check',
        amount: 25,
        receivedOn: '2026-12-12',
        reference: '1042',
        clientPaymentId: 'pay-1',
      },
      // Sent through the client bound to the session just checked, never the shared one.
      BOUND_CLIENT
    );
  });

  it('drops the record and announces the form once the server answers', async () => {
    const write = vi.fn().mockResolvedValue(ANSWER);
    const heard = vi.fn();
    const stop = onDeskPaymentRecorded(heard);
    const record = keep();

    await expect(sendDeskPayment(record, { write, session: liveUserId })).resolves.toBe('recorded');

    expect(listDeskPayments()).toHaveLength(0);
    expect(heard).toHaveBeenCalledWith({
      enrollmentId: 'enr-1',
      showId: 'show-1',
      recorded: ANSWER,
    });
    stop();
  });

  it('tells other tabs, so their open forms show the new balance', async () => {
    const write = vi.fn().mockResolvedValue(ANSWER);
    const otherTab = new BroadcastChannel('myk9-desk-payments');
    const heard = new Promise<unknown>(resolve => {
      otherTab.onmessage = message => resolve(message.data);
    });

    await sendDeskPayment(keep(), { write, session: liveUserId });

    await expect(heard).resolves.toEqual({
      enrollmentId: 'enr-1',
      showId: 'show-1',
      recorded: ANSWER,
    });
    otherTab.close();
  });

  it('replays a lost answer once under the same id, and one record is settled', async () => {
    // The first send reached the server and committed, then the answer was lost.
    const write = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(ANSWER);
    const record = keep();

    await expect(sendDeskPayment(record, { write, session: liveUserId })).resolves.toBe(
      'unreachable'
    );
    expect(listDeskPayments()).toHaveLength(1);
    await expect(
      sendDeskPayment(listDeskPayments()[0]!, { write, session: liveUserId })
    ).resolves.toBe('recorded');

    expect(write).toHaveBeenCalledTimes(2);
    expect(write.mock.calls[0]).toEqual(write.mock.calls[1]);
    expect(listDeskPayments()).toHaveLength(0);
  });

  it('keeps the payment when no answer comes in time', async () => {
    vi.useFakeTimers();
    const write = vi.fn().mockReturnValue(new Promise(() => {}));
    const pending = sendDeskPayment(keep(), { write, session: liveUserId });

    await vi.advanceTimersByTimeAsync(DESK_SEND_TIMEOUT_MS);

    await expect(pending).resolves.toBe('unreachable');
    expect(listDeskPayments()).toHaveLength(1);
  });

  it("records the server's refusal and never sends that payment again", async () => {
    const write = vi
      .fn()
      .mockRejectedValue(pgError('22023', 'a payment amount must be greater than zero'));
    const record = keep();

    await expect(sendDeskPayment(record, { write, session: liveUserId })).resolves.toBe('refused');
    const [refused] = listDeskPayments();
    expect(refused?.refusal).toBe('myK9Show said: a payment amount must be greater than zero.');
    await expect(sendDeskPayment(refused!, { write, session: liveUserId })).resolves.toBe(
      'refused'
    );
    expect(write).toHaveBeenCalledTimes(1);
    expect(countUnsentForForm('enr-1')).toBe(0);
    expect(countKeptDeskPayments()).toBe(1);
  });

  it('never shows a technical refusal raw', async () => {
    const write = vi.fn().mockRejectedValue(pgError('22023', 'enrollment x not found'));
    await sendDeskPayment(keep(), { write, session: liveUserId });
    expect(listDeskPayments()[0]?.refusal).toBe('myK9Show could not accept it.');
  });

  it('notes a 42501 and keeps it to send again: a lapsed session raises it too', async () => {
    const write = vi.fn().mockRejectedValue(pgError('42501', 'permission denied'));
    await expect(sendDeskPayment(keep(), { write, session: liveUserId })).resolves.toBe('denied');
    expect(listDeskPayments()[0]).toMatchObject({ refusal: null, accountRefused: true });
  });

  it('sends nothing when the live session is another account', async () => {
    const write = vi.fn().mockResolvedValue(ANSWER);
    const outcome = await sendDeskPayment(keep(), {
      write,
      session: async () => ({ userId: 'user-b', client: BOUND_CLIENT }),
    });
    expect(outcome).toBe('not-owner');
    expect(write).not.toHaveBeenCalled();
    expect(listDeskPayments()).toHaveLength(1);
  });

  it('sends nothing when no session can be read', async () => {
    const write = vi.fn().mockResolvedValue(ANSWER);
    const outcome = await sendDeskPayment(keep(), { write, session: async () => null });
    expect(outcome).toBe('not-owner');
    expect(write).not.toHaveBeenCalled();
  });

  it('treats its id already saved with other details as on the form', async () => {
    const write = vi
      .fn()
      .mockRejectedValue(
        pgError(
          '22023',
          'client_payment_id pay-1 was already saved with a different received date or reference'
        )
      );
    await expect(sendDeskPayment(keep(), { write, session: liveUserId })).resolves.toBe('recorded');
    expect(listDeskPayments()).toHaveLength(0);
  });

  it('does not start a second send of the same id while one is running', async () => {
    let finish: (value: typeof ANSWER) => void = () => {};
    const write = vi.fn().mockReturnValue(new Promise(resolve => (finish = resolve)));
    const record = keep();

    const first = sendDeskPayment(record, { write, session: liveUserId });
    await expect(sendDeskPayment(record, { write, session: liveUserId })).resolves.toBe('busy');
    finish(ANSWER);
    await expect(first).resolves.toBe('recorded');
    expect(write).toHaveBeenCalledTimes(1);
  });
});

describe('sendOwnDeskPayments', () => {
  it("sends only the signed-in account's payments", async () => {
    const write = vi.fn().mockResolvedValue(ANSWER);
    keep({ clientPaymentId: 'mine' });
    keep({ clientPaymentId: 'theirs', ownerId: 'user-b' });

    await sendOwnDeskPayments(() => 'user-a', listDeskPayments(), { write, session: liveUserId });

    expect(write).toHaveBeenCalledTimes(1);
    expect(write.mock.calls[0]?.[1]).toMatchObject({ clientPaymentId: 'mine' });
    expect(listDeskPayments().map(r => r.clientPaymentId)).toEqual(['theirs']);
  });

  it('skips a payment settled elsewhere while an earlier send was running', async () => {
    keep({ clientPaymentId: 'one' });
    keep({ clientPaymentId: 'two' });
    const write = vi
      .fn()
      .mockImplementation(async (_e: string, action: { clientPaymentId: string }) => {
        // Meanwhile Send now (or another tab) records the second one.
        if (action.clientPaymentId === 'one') forgetDeskPayment('two');
        return ANSWER;
      });

    await sendOwnDeskPayments(() => 'user-a', listDeskPayments(), { write, session: liveUserId });

    expect(write).toHaveBeenCalledTimes(1);
  });

  it('stops sending once the account changes mid-run', async () => {
    let signedIn: string | null = 'user-a';
    const write = vi.fn().mockImplementation(async () => {
      signedIn = 'user-b';
      return ANSWER;
    });
    keep({ clientPaymentId: 'one' });
    keep({ clientPaymentId: 'two' });

    await sendOwnDeskPayments(() => signedIn, listDeskPayments(), { write, session: liveUserId });

    expect(write).toHaveBeenCalledTimes(1);
    expect(listDeskPayments().map(r => r.clientPaymentId)).toEqual(['two']);
  });

  it('a payment refused for this account does not hold up the others', async () => {
    const write = vi
      .fn()
      .mockRejectedValueOnce(pgError('42501', 'permission denied'))
      .mockResolvedValueOnce(ANSWER);
    keep({ clientPaymentId: 'one' });
    keep({ clientPaymentId: 'two' });

    await sendOwnDeskPayments(() => 'user-a', listDeskPayments(), { write, session: liveUserId });

    expect(write).toHaveBeenCalledTimes(2);
    expect(listDeskPayments().map(r => r.clientPaymentId)).toEqual(['one']);
  });

  it('a payment that keeps failing never holds up the ones after it', async () => {
    const write = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error('boom'), { code: 'XX000' }))
      .mockResolvedValueOnce(ANSWER);
    keep({ clientPaymentId: 'one' });
    keep({ clientPaymentId: 'two' });

    await sendOwnDeskPayments(() => 'user-a', listDeskPayments(), { write, session: liveUserId });

    expect(write).toHaveBeenCalledTimes(2);
    expect(listDeskPayments().map(r => r.clientPaymentId)).toEqual(['one']);
  });

  it('never throws when the device cannot store a refusal (storage full)', async () => {
    const write = vi
      .fn()
      .mockRejectedValue(pgError('22023', 'a payment amount must be greater than zero'));
    const record = keep();
    const setItem = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });

    await expect(sendDeskPayment(record, { write, session: liveUserId })).resolves.toBe('refused');
    setItem.mockRestore();
  });

  it('a recorded payment stays recorded when the device cannot drop it', async () => {
    const write = vi.fn().mockResolvedValue(ANSWER);
    const record = keep();
    const removeItem = vi.spyOn(localStorage, 'removeItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });

    await expect(sendDeskPayment(record, { write, session: liveUserId })).resolves.toBe('recorded');
    removeItem.mockRestore();
  });
});
