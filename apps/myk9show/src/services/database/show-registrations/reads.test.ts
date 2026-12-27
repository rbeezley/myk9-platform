import { createDatabaseError } from '@/services/database/databaseError';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { serverUnreachable } from '@/services/database/registrations/serverUnreachable';
import { createShowRegistration } from './reads';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
  logQuery: vi.fn(),
}));

vi.mock('../supabaseClient', () => ({
  supabase: {
    from: mocks.from,
    rpc: mocks.rpc,
  },
  logQuery: mocks.logQuery,
  createDatabaseError,
}));

function makeExistingEnrollmentQuery() {
  return {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({
      data: {
        id: 'enrollment-existing',
        show_id: 'show-1',
        handler_id: 'handler-1',
        confirmation_number: 'MK9-000123',
        status: 'draft',
        total_fees: 0,
        payment_status: 'paid_by_check',
        payment_method: 'check',
        payment_reference: 'receipt-100',
        total_amount: 3000,
        paid_amount: 30,
        created_at: '2026-07-05T00:00:00Z',
        updated_at: '2026-07-05T00:00:00Z',
      },
      error: null,
    }),
    insert: vi.fn().mockReturnThis(),
    single: vi.fn().mockResolvedValue({
      data: {
        id: 'enrollment-new',
        show_id: 'show-1',
        handler_id: 'handler-1',
        confirmation_number: 'MK9-999999',
        status: 'draft',
        total_fees: 0,
        payment_status: 'pending',
        payment_method: null,
        payment_reference: null,
        created_at: '2026-07-05T00:00:00Z',
        updated_at: '2026-07-05T00:00:00Z',
      },
      error: null,
    }),
  };
}

function makeExistingEnrollmentPaymentUpdateQuery() {
  return {
    update: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    single: vi.fn().mockResolvedValue({
      data: {
        id: 'enrollment-existing',
        show_id: 'show-1',
        handler_id: 'handler-1',
        confirmation_number: 'MK9-000123',
        status: 'draft',
        total_fees: 0,
        payment_status: 'paid',
        payment_method: 'secretary_paid',
        payment_reference: 'receipt-200',
        total_amount: 10000,
        paid_amount: 100,
        created_at: '2026-07-05T00:00:00Z',
        updated_at: '2026-07-05T00:00:00Z',
      },
      error: null,
    }),
  };
}

function makeNewEnrollmentQuery() {
  return {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
    insert: vi.fn().mockReturnThis(),
    single: vi.fn().mockResolvedValue({
      data: {
        id: 'enrollment-new',
        show_id: 'show-1',
        handler_id: 'handler-1',
        confirmation_number: 'MK9-999999',
        status: 'draft',
        total_fees: 0,
        payment_status: 'paid',
        payment_method: 'secretary_paid',
        payment_reference: 'receipt-100',
        total_amount: 7000,
        paid_amount: 70,
        created_at: '2026-07-05T00:00:00Z',
        updated_at: '2026-07-05T00:00:00Z',
      },
      error: null,
    }),
  };
}

describe('createShowRegistration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns an existing enrollment before insert to avoid the handled 409 path', async () => {
    const query = makeExistingEnrollmentQuery();
    mocks.from.mockReturnValue(query);

    const result = await createShowRegistration('show-1', 'handler-1');

    expect(result.error).toBeNull();
    expect(result.data?.id).toBe('enrollment-existing');
    expect(query.insert).not.toHaveBeenCalled();
    expect(query.select).toHaveBeenCalledWith('*');
    expect(query.eq).toHaveBeenCalledWith('show_id', 'show-1');
    expect(query.eq).toHaveBeenCalledWith('handler_id', 'handler-1');
  });

  // MYK9-1634: the total, status, paid amount and method are the database's.
  // The client writes the payment details it was given, and nothing else.
  it('writes only the given payment details on insert, never money or status', async () => {
    const query = makeNewEnrollmentQuery();
    mocks.from.mockReturnValue(query);

    const result = await createShowRegistration('show-1', 'handler-1', {
      paymentReference: 'receipt-100',
      paymentDate: '2026-07-07',
    });

    expect(result.error).toBeNull();
    expect(query.insert).toHaveBeenCalledWith({
      show_id: 'show-1',
      handler_id: 'handler-1',
      payment_reference: 'receipt-100',
      payment_date: '2026-07-07',
    });
  });

  it('writes only the given details onto an existing enrollment and never blanks the rest', async () => {
    const existingQuery = makeExistingEnrollmentQuery();
    const updateQuery = makeExistingEnrollmentPaymentUpdateQuery();
    mocks.from.mockReturnValueOnce(existingQuery).mockReturnValueOnce(updateQuery);

    const result = await createShowRegistration('show-1', 'handler-1', { checkNumber: '1001' });

    expect(result.error).toBeNull();
    expect(existingQuery.insert).not.toHaveBeenCalled();
    expect(updateQuery.update).toHaveBeenCalledWith({ check_number: '1001' });
    expect(updateQuery.eq).toHaveBeenCalledWith('id', 'enrollment-existing');
  });

  // MYK9-2149 (Codex P2): the payment step sends every detail field, blank ones included,
  // whatever choice the secretary switched to. Blank never overwrites what the form has.
  it('never writes blank details over the existing ones', async () => {
    const existingQuery = makeExistingEnrollmentQuery();
    const updateQuery = makeExistingEnrollmentPaymentUpdateQuery();
    mocks.from.mockReturnValueOnce(existingQuery).mockReturnValueOnce(updateQuery);

    const result = await createShowRegistration('show-1', 'handler-1', {
      checkNumber: '',
      paymentDate: '',
      paymentReference: '  ',
      groupReference: '',
      paymentNotes: 'Mailed with the form',
    });

    expect(result.error).toBeNull();
    expect(updateQuery.update).toHaveBeenCalledWith({ payment_notes: 'Mailed with the form' });
  });

  it('makes no write at all when every detail is blank', async () => {
    const existingQuery = makeExistingEnrollmentQuery();
    mocks.from.mockReturnValueOnce(existingQuery);

    const result = await createShowRegistration('show-1', 'handler-1', {
      checkNumber: '',
      paymentDate: '',
      paymentReference: '',
      groupReference: '',
      paymentNotes: '',
    });

    expect(result.error).toBeNull();
    expect(mocks.from).toHaveBeenCalledTimes(1);
  });

  it('makes no write onto an existing enrollment when no details are given', async () => {
    const existingQuery = makeExistingEnrollmentQuery();
    mocks.from.mockReturnValueOnce(existingQuery);

    const result = await createShowRegistration('show-1', 'handler-1', {});

    expect(result.error).toBeNull();
    expect(result.data?.id).toBe('enrollment-existing');
    expect(mocks.from).toHaveBeenCalledTimes(1);
  });

  // MYK9-2887: a cached handler id from before a person merge. The database maps the insert
  // onto the kept record, which already has an enrollment for this show.
  it('finds the kept record’s enrollment when a merged handler id collides', async () => {
    const lookupMerged = makeNewEnrollmentQuery();
    lookupMerged.single.mockResolvedValue({
      data: null,
      error: { code: '23505', message: 'duplicate key' },
    });
    const retryMerged = makeNewEnrollmentQuery();
    const lookupKept = makeExistingEnrollmentQuery();
    mocks.from
      .mockReturnValueOnce(lookupMerged)
      .mockReturnValueOnce(lookupMerged)
      .mockReturnValueOnce(retryMerged)
      .mockReturnValueOnce(lookupKept);
    mocks.rpc.mockResolvedValue({ data: 'handler-kept', error: null });

    const result = await createShowRegistration('show-1', 'handler-merged');

    expect(mocks.rpc).toHaveBeenCalledWith('person_live_id', { p_person_id: 'handler-merged' });
    expect(lookupKept.eq).toHaveBeenCalledWith('handler_id', 'handler-kept');
    expect(result.error).toBeNull();
    expect(result.data?.id).toBe('enrollment-existing');
  });

  it('does not ask for a live id when the ordinary race finds the row', async () => {
    const lookup = makeNewEnrollmentQuery();
    lookup.single.mockResolvedValue({ data: null, error: { code: '23505', message: 'dup' } });
    mocks.from
      .mockReturnValueOnce(lookup)
      .mockReturnValueOnce(lookup)
      .mockReturnValueOnce(makeExistingEnrollmentQuery());

    const result = await createShowRegistration('show-1', 'handler-1');

    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(result.data?.id).toBe('enrollment-existing');
  });

  it('keeps the message and code of a failed read, so a dropped connection is recognised (MYK9-3666)', async () => {
    const query = makeExistingEnrollmentQuery();
    query.maybeSingle.mockResolvedValue({
      data: null as never,
      error: { message: 'TypeError: Failed to fetch', code: '' } as never,
    });
    mocks.from.mockReturnValue(query);
    const result = await createShowRegistration('show-1', 'handler-1');
    expect(result.error?.message).toBe('TypeError: Failed to fetch');
    expect(serverUnreachable(result.error)).toBe(true);
  });

  it('keeps the message of a failed insert too', async () => {
    const query = makeExistingEnrollmentQuery();
    query.maybeSingle.mockResolvedValue({ data: null as never, error: null });
    query.single.mockResolvedValue({
      data: null as never,
      error: { message: 'TypeError: Failed to fetch', code: '' } as never,
    });
    mocks.from.mockReturnValue(query);
    const result = await createShowRegistration('show-1', 'handler-1');
    expect(serverUnreachable(result.error)).toBe(true);
  });
});
