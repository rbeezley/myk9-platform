import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createDatabaseError } from '@/services/database/databaseError';
import {
  isWaitlistSpotOpened,
  entrySubmitErrorMessage,
} from '@/features/registration/entrySubmitErrorCopy';

// MYK9-2685: "Join waitlist" marks every line, and the server's spot-opened refusal reaches the
// exhibitor in its own words.
const { rpcMock } = vi.hoisted(() => ({ rpcMock: vi.fn() }));

vi.mock('../supabaseClient', () => ({
  supabase: { rpc: rpcMock },
  logQuery: vi.fn(),
  createDatabaseError,
}));

import { submitShowEntries } from './writes';

const SPOT_OPENED =
  'Good news: a spot opened in Container Novice A (Trial 1), so it is no longer a waitlist request. Nothing was entered. Check the price and choose how to pay, or remove the class.';

function submit(waitlistOnly?: boolean) {
  return submitShowEntries({
    showId: 'show-1',
    registrationId: 'reg-1',
    entries: [
      {
        dogId: 'dog-1',
        classId: 'class-1',
        handlerName: 'Pat Handler',
        paymentMethod: null,
        clientFeeCents: 3000,
      },
      {
        dogId: 'dog-1',
        classId: 'class-2',
        handlerName: 'Pat Handler',
        paymentMethod: null,
        clientFeeCents: 3000,
      },
    ],
    submissionId: 'sub-1',
    paymentMethod: null,
    submissionSource: 'self_service',
    ...(waitlistOnly !== undefined ? { waitlistOnly } : {}),
  });
}

describe('submitShowEntries waitlist-only (MYK9-2685)', () => {
  beforeEach(() => {
    rpcMock.mockReset();
    rpcMock.mockResolvedValue({
      data: { entries: [], outcomes: [], registration_id: 'reg-1', submission_id: 'sub-1' },
      error: null,
    });
  });

  it('marks every line waitlist_only and sends no payment method', async () => {
    await submit(true);

    const payload = rpcMock.mock.calls[0]?.[1] as {
      p_payment_method: unknown;
      p_entries: Array<Record<string, unknown>>;
    };
    expect(payload.p_payment_method).toBeNull();
    expect(payload.p_entries.map(line => line.waitlist_only)).toEqual([true, true]);
  });

  it('sends no waitlist_only key otherwise', async () => {
    await submit();
    await submit(false);

    for (const call of rpcMock.mock.calls) {
      const payload = call[1] as { p_entries: Array<Record<string, unknown>> };
      expect(payload.p_entries.some(line => 'waitlist_only' in line)).toBe(false);
    }
  });

  it("shows the server's spot-opened sentence and marks the error as that refusal", async () => {
    rpcMock.mockResolvedValue({
      data: null,
      error: { code: 'P0001', message: SPOT_OPENED, hint: 'waitlist_spot_opened', details: null },
    });

    const error = await submit(true).catch((caught: unknown) => caught);

    expect(isWaitlistSpotOpened(error)).toBe(true);
    expect(entrySubmitErrorMessage(error, 'exhibitorSubmit')).toBe(SPOT_OPENED);
  });
});
