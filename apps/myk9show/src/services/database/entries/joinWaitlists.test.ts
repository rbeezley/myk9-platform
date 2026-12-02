import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createDatabaseError } from '@/services/database/databaseError';
import {
  entrySubmitErrorMessage,
  isWaitlistSpotOpened,
} from '@/features/registration/entrySubmitErrorCopy';

// MYK9-2685: the wizard's "Join waitlist" sends every line to join_waitlists, and the server's
// spot-opened refusal reaches the exhibitor in its own words.
const { rpcMock } = vi.hoisted(() => ({ rpcMock: vi.fn() }));

vi.mock('../supabaseClient', () => ({
  supabase: { rpc: rpcMock },
  createDatabaseError,
}));

import { joinWaitlists } from './joinWaitlists';

const SPOT_OPENED =
  'Good news: a spot opened in Container Novice A (Trial 1), so it is no longer a waitlist request. Nothing was entered. Check the price and choose how to pay, or remove the class.';

function join() {
  return joinWaitlists({
    exhibitorProfileId: 'profile-1',
    lines: [
      { dogId: 'dog-1', classId: 'class-1', handlerId: 'person-7' },
      { dogId: 'dog-1', classId: 'class-2' },
    ],
  });
}

describe('joinWaitlists (MYK9-2685)', () => {
  beforeEach(() => {
    rpcMock.mockReset();
  });

  it('sends every line, with no fee or payment method, and returns waitlisted outcomes', async () => {
    rpcMock.mockResolvedValue({
      data: [
        { class_id: 'class-1', dog_id: 'dog-1', waitlist_entry_id: 'w-1', waitlist_position: 2 },
        { class_id: 'class-2', dog_id: 'dog-1', waitlist_entry_id: 'w-2', waitlist_position: 1 },
      ],
      error: null,
    });

    const outcomes = await join();

    expect(rpcMock).toHaveBeenCalledWith('join_waitlists', {
      p_exhibitor_id: 'profile-1',
      p_lines: [
        { class_id: 'class-1', dog_id: 'dog-1', handler_id: 'person-7' },
        { class_id: 'class-2', dog_id: 'dog-1' },
      ],
    });
    expect(
      outcomes.map(o => [o.outcome, o.waitlistEntryId, o.waitlistPosition, o.feeCents])
    ).toEqual([
      ['waitlisted', 'w-1', 2, 0],
      ['waitlisted', 'w-2', 1, 0],
    ]);
  });

  it("shows the server's spot-opened sentence and marks the error as that refusal", async () => {
    rpcMock.mockResolvedValue({
      data: null,
      error: { code: 'P0001', message: SPOT_OPENED, hint: 'waitlist_spot_opened', details: null },
    });

    const error = await join().catch((caught: unknown) => caught);

    expect(isWaitlistSpotOpened(error)).toBe(true);
    expect(entrySubmitErrorMessage(error, 'waitlistJoin')).toBe(SPOT_OPENED);
  });

  it('says a full class with no wait list in the server words', async () => {
    const message =
      'This class is full and is not taking a waitlist: Container Advanced A (Trial 1)';
    rpcMock.mockResolvedValue({
      data: null,
      error: { code: '42501', message, hint: null, details: null },
    });

    const error = await join().catch((caught: unknown) => caught);

    expect(isWaitlistSpotOpened(error)).toBe(false);
    expect(entrySubmitErrorMessage(error, 'waitlistJoin')).toBe(message);
  });
});
