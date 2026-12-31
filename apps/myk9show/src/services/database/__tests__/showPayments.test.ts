import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EnrollmentPaymentError,
  listClassRefundEntryIds,
  listShowPayments,
  markEnrollmentPaidOnline,
  recordEnrollmentPayment,
} from '../show-payments';

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));

vi.mock('../supabaseClient', () => ({
  supabase: { rpc: mocks.rpc, from: mocks.from },
}));

function selectChain(pages: Array<{ data: unknown[] | null; error: { message: string } | null }>) {
  const range = vi.fn();
  pages.forEach(page => range.mockResolvedValueOnce(page));
  const chain = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    order: vi.fn(() => chain),
    range,
  };
  mocks.from.mockReturnValue(chain);
  return chain;
}

describe('record_enrollment_payment arguments (MYK9-677)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.rpc.mockResolvedValue({ data: { id: 'enr-1' }, error: null });
  });

  it('sends a partial check as THIS payment with its received day and check number', async () => {
    await recordEnrollmentPayment('enr-1', {
      kind: 'payment',
      method: 'check',
      amount: 35,
      receivedOn: '2026-08-27',
      reference: ' 1042 ',
      clientPaymentId: 'b6c1f0de-3a52-4d6e-9f1a-7c2e5d8b4a01',
    });

    // MYK9-1936: the payment's own id, so a retry is recorded once.
    expect(mocks.rpc).toHaveBeenCalledWith('record_enrollment_payment', {
      p_enrollment_id: 'enr-1',
      p_kind: 'payment',
      p_amount: 35,
      p_method: 'check',
      p_received_on: '2026-08-27',
      p_reference: '1042',
      p_client_payment_id: 'b6c1f0de-3a52-4d6e-9f1a-7c2e5d8b4a01',
    });
  });

  it('sends Paid in Full as a NULL amount, so the server pays the balance', async () => {
    await recordEnrollmentPayment('enr-1', {
      kind: 'payment',
      method: 'cash',
      amount: null,
      receivedOn: '2026-09-17',
      clientPaymentId: '5d2a9e4c-81f3-4b07-a6d5-0e9c3f7b2a64',
    });

    expect(mocks.rpc).toHaveBeenCalledWith(
      'record_enrollment_payment',
      expect.objectContaining({
        p_amount: null,
        p_method: 'cash',
        p_reference: null,
        p_client_payment_id: '5d2a9e4c-81f3-4b07-a6d5-0e9c3f7b2a64',
      })
    );
  });

  it('sends a refund with its method (NULL = not desk money), notes and its own id', async () => {
    await recordEnrollmentPayment('enr-1', {
      kind: 'refund',
      method: null,
      amount: 20,
      receivedOn: '2026-09-17',
      notes: 'Card (manual)',
      clientPaymentId: '8b1f3c2e-6d4a-4f0b-9e7c-2a5d1c3b4e6f',
    });

    expect(mocks.rpc).toHaveBeenCalledWith('record_enrollment_payment', {
      p_enrollment_id: 'enr-1',
      p_kind: 'refund',
      p_amount: 20,
      p_method: null,
      p_received_on: '2026-09-17',
      p_note: 'Card (manual)',
      p_client_payment_id: '8b1f3c2e-6d4a-4f0b-9e7c-2a5d1c3b4e6f',
    });
  });

  it('sends a Payment Due reset as a bare reversal', async () => {
    await recordEnrollmentPayment('enr-1', { kind: 'reversal' });

    expect(mocks.rpc).toHaveBeenCalledWith('record_enrollment_payment', {
      p_enrollment_id: 'enr-1',
      p_kind: 'reversal',
    });
  });

  it("throws the server's message", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'not authorized' } });

    await expect(recordEnrollmentPayment('enr-1', { kind: 'reversal' })).rejects.toThrow(
      'not authorized'
    );
  });
});

describe('mark_enrollment_paid_online (MYK9-773)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('asks the server to mark the enrollment paid online and returns its answer', async () => {
    const answer = {
      id: 'enr-1',
      payment_status: 'paid_online',
      entries: [{ id: 'entry-1', payment_status: 'paid' }],
    };
    mocks.rpc.mockResolvedValue({ data: answer, error: null });

    const recorded = await markEnrollmentPaidOnline('enr-1');

    expect(mocks.rpc).toHaveBeenCalledWith('mark_enrollment_paid_online', {
      p_enrollment_id: 'enr-1',
    });
    expect(recorded).toEqual(answer);
  });

  it("throws the server's refusal instead of reporting the enrollment paid", async () => {
    mocks.rpc.mockResolvedValue({
      data: null,
      error: { message: 'not authorized to record payments for enrollment enr-1' },
    });

    await expect(markEnrollmentPaidOnline('enr-1')).rejects.toThrow('not authorized');
  });
});

// MYK9-1824: the Postgres code survives, so the desk can tell the RPCs' own
// refusals (22023) from failures it must not show raw.
describe('enrollment payment errors keep their code', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('record_enrollment_payment throws an EnrollmentPaymentError with the code', async () => {
    mocks.rpc.mockResolvedValue({
      data: null,
      error: { message: 'received date is after today', code: '22023' },
    });

    await expect(recordEnrollmentPayment('enr-1', { kind: 'reversal' })).rejects.toMatchObject({
      name: 'EnrollmentPaymentError',
      message: 'received date is after today',
      code: '22023',
    });
  });

  it('mark_enrollment_paid_online throws an EnrollmentPaymentError with the code', async () => {
    mocks.rpc.mockResolvedValue({
      data: null,
      error: { message: 'not authorized to record payments for enrollment enr-1', code: '42501' },
    });

    const failure = markEnrollmentPaidOnline('enr-1');
    await expect(failure).rejects.toBeInstanceOf(EnrollmentPaymentError);
    await expect(failure).rejects.toMatchObject({ code: '42501' });
  });
});

describe('listShowPayments', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("reads every page of a show's ledger, never a truncated first page", async () => {
    const fullPage = Array.from({ length: 1000 }, (_, i) => ({ id: `r${i}` }));
    const chain = selectChain([
      { data: fullPage, error: null },
      { data: [{ id: 'last' }], error: null },
    ]);

    const rows = await listShowPayments('show-1');

    expect(mocks.from).toHaveBeenCalledWith('show_payments');
    expect(chain.eq).toHaveBeenCalledWith('show_id', 'show-1');
    expect(chain.range).toHaveBeenNthCalledWith(1, 0, 999);
    expect(chain.range).toHaveBeenNthCalledWith(2, 1000, 1999);
    expect(rows).toHaveLength(1001);
  });

  it('throws on a read error instead of reporting an empty ledger', async () => {
    selectChain([{ data: null, error: { message: 'permission denied' } }]);

    await expect(listShowPayments('show-1')).rejects.toThrow('permission denied');
  });
});

describe('listClassRefundEntryIds (MYK9-2806)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("reads the show's refund rows and keeps the classes they name", async () => {
    const chain = selectChain([
      {
        data: [
          { id: 'p1', for_entry_id: 'entry-a' },
          { id: 'p2', for_entry_id: null },
          { id: 'p3', for_entry_id: 'entry-b' },
        ],
        error: null,
      },
    ]);
    await expect(listClassRefundEntryIds('show-1')).resolves.toEqual(
      new Set(['entry-a', 'entry-b'])
    );
    expect(mocks.from).toHaveBeenCalledWith('show_payments');
    expect(chain.eq).toHaveBeenCalledWith('show_id', 'show-1');
    expect(chain.eq).toHaveBeenCalledWith('kind', 'refund');
  });

  it('throws when the read fails, so the caller can say it does not know', async () => {
    selectChain([{ data: null, error: { message: 'offline' } }]);
    await expect(listClassRefundEntryIds('show-1')).rejects.toThrow('offline');
  });
});
