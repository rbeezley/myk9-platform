import { createDatabaseError } from '@/services/database/databaseError';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { submitShowEntries } from '../../entries';
import {
  DESK_PAYMENT_NOT_ALLOWED_CODE,
  ENTRY_SUBMIT_FAILED,
  entrySubmitErrorMessage,
} from '@/features/registration/entrySubmitErrorCopy';

const mockRpc = vi.fn();

vi.mock('../../supabaseClient', () => ({
  supabase: {
    rpc: (...args: unknown[]) => mockRpc(...args),
  },
  logQuery: vi.fn(),
  createDatabaseError,
}));

const params = {
  showId: 'show-uuid-1',
  registrationId: 'enrollment-uuid-1',
  entries: [
    {
      dogId: 'dog-uuid-1',
      classId: 'class-uuid-1',
      handlerName: 'Pat Owner',
      paymentMethod: 'secretary_paid',
      clientFeeCents: 3000,
    },
  ],
  submissionId: 'sub-uuid-1',
  paymentMethod: 'secretary_paid',
  submissionSource: 'organizer' as const,
};

// What PostgREST returns for the RAISE in
// 20261201183700_myk9_2520_refuse_desk_payment_without_record_right.sql.
const REFUSAL = {
  message: "You can't record a payment for this club's show.",
  code: '42501',
  details: null,
  hint: 'desk_payment_not_allowed',
};

describe('submitShowEntries: a desk payment the caller may not record (MYK9-2520)', () => {
  beforeEach(() => {
    mockRpc.mockReset();
  });

  it('maps the refusal to its code and the wizard shows its sentence', async () => {
    mockRpc.mockResolvedValue({ data: null, error: REFUSAL });

    const caught = await submitShowEntries(params).catch((error: unknown) => error);

    expect(caught).toMatchObject({
      name: 'DatabaseError',
      code: DESK_PAYMENT_NOT_ALLOWED_CODE,
      message: REFUSAL.message,
    });
    expect(entrySubmitErrorMessage(caught, 'organizerSubmit')).toBe(REFUSAL.message);
    expect(entrySubmitErrorMessage(caught, 'exhibitorSubmit')).toBe(REFUSAL.message);
  });

  it('keeps any other 42501 on the fixed sentence', async () => {
    mockRpc.mockResolvedValue({
      data: null,
      error: {
        message: 'registration abc does not belong to the caller',
        code: '42501',
        details: null,
        hint: null,
      },
    });

    const caught = await submitShowEntries(params).catch((error: unknown) => error);

    expect(caught).toMatchObject({ code: '42501' });
    expect(entrySubmitErrorMessage(caught, 'organizerSubmit')).toBe(
      ENTRY_SUBMIT_FAILED.organizerSubmit
    );
  });
});
