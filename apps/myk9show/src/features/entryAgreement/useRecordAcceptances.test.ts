import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  outOfReach: vi.fn(() => false),
  unsent: vi.fn(async () => false),
}));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...args: unknown[]) => ({ abortSignal: () => mocks.rpc(...args) }),
  },
}));
vi.mock('@/features/registration/entrySaveTarget', () => ({
  serverOutOfReach: mocks.outOfReach,
  hasUnsentDog: mocks.unsent,
}));

import { useRecordAcceptances } from './useRecordAcceptances';
import {
  AGREEMENT_CHANGED_MESSAGE,
  AGREEMENT_RECORD_FAILED_MESSAGE,
  PAPER_AGREEMENT_RECORD_FAILED_MESSAGE,
} from './entryAgreementRecord';
import { carriedAgreement, forgetRecordedAgreement } from './agreementCarryOver';

const base = {
  showId: 'show-1',
  dogIds: ['dog-1'],
  acceptance: {
    acceptanceId: 'tick-1',
    agreementText: 'Wording.',
    acceptedAt: '2027-01-05T15:00:00Z',
  },
  staff: false,
  canFileOffline: false,
  recordWaivers: async () => undefined,
};
const record = (over: Partial<Parameters<typeof useRecordAcceptances>[0]> = {}) =>
  renderHook(() => useRecordAcceptances({ ...base, ...over })).result.current();

beforeEach(() => {
  mocks.rpc.mockReset().mockResolvedValue({ error: null, status: 200 });
  mocks.outOfReach.mockReturnValue(false);
  mocks.unsent.mockResolvedValue(false);
  forgetRecordedAgreement();
});

describe('useRecordAcceptances (MYK9-3832)', () => {
  it('records the exhibitor’s own acceptance with the wording shown', async () => {
    await expect(record()).resolves.toBeUndefined();
    expect(mocks.rpc).toHaveBeenCalledWith('record_entry_agreement', {
      p_acceptance_id: 'tick-1',
      p_show_id: 'show-1',
      p_dog_ids: ['dog-1'],
      p_method: 'online',
      p_agreement_text: 'Wording.',
      p_accepted_at: '2027-01-05T15:00:00Z',
    });
  });

  it('records a staff entry as a signed paper form, never as online', async () => {
    await record({ staff: true, canFileOffline: true, acceptance: base.acceptance });
    expect(mocks.rpc).toHaveBeenCalledWith(
      'record_entry_agreement',
      expect.objectContaining({ p_method: 'paper' })
    );
  });

  it('files nothing when the show has no agreement or it is not ticked', async () => {
    await record({ acceptance: undefined });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('stops an exhibitor whose record fails', async () => {
    mocks.rpc.mockResolvedValue({ error: { message: 'boom' }, status: 500 });
    await expect(record()).rejects.toThrow(AGREEMENT_RECORD_FAILED_MESSAGE);
  });

  it('says the wording changed', async () => {
    mocks.rpc.mockResolvedValue({
      error: { hint: 'entry_agreement_changed' },
      status: 400,
    });
    await expect(record()).rejects.toThrow(AGREEMENT_CHANGED_MESSAGE);
  });

  it('hands the desk a filing to queue when the server cannot be reached', async () => {
    mocks.outOfReach.mockReturnValue(true);
    await expect(
      record({ staff: true, canFileOffline: true, acceptance: base.acceptance })
    ).resolves.toEqual({
      waiverVersionIds: [],
      entryAgreement: base.acceptance,
    });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('queues when the connection drops mid-call', async () => {
    mocks.rpc.mockResolvedValue({ error: { message: 'Failed to fetch' }, status: 0 });
    await expect(record({ staff: true, canFileOffline: true })).resolves.toMatchObject({
      entryAgreement: { acceptanceId: 'tick-1' },
    });
  });

  it('does not queue a refusal the server gave', async () => {
    mocks.rpc.mockResolvedValue({ error: { message: 'no' }, status: 403 });
    await expect(record({ staff: true, canFileOffline: true })).rejects.toThrow(
      PAPER_AGREEMENT_RECORD_FAILED_MESSAGE
    );
  });

  it('keeps the paper waivers of the filing and adds the agreement to it', async () => {
    const waivers = { waiverVersionIds: ['v-1'], signerPersonId: 'owner-1' };
    await expect(
      record({ staff: true, canFileOffline: true, recordWaivers: async () => waivers })
    ).resolves.toMatchObject({ ...waivers, entryAgreement: base.acceptance });
  });

  it('records nothing when a waiver refuses first', async () => {
    await expect(
      record({
        recordWaivers: async () => {
          throw new Error('sign the waiver');
        },
      })
    ).rejects.toThrow('sign the waiver');
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  // MYK9-3920: /cart reuses it only once the server has it, and only for her own online tick.
  describe('carry-over to /cart', () => {
    const carried = () => carriedAgreement('user-1', 'show-1', 'Wording.', ['dog-1'], Date.now());

    it('keeps her recorded online agreement for /cart', async () => {
      await record({ userId: 'user-1' });
      expect(carried()).toEqual(base.acceptance);
    });

    it('keeps nothing for a staff paper entry', async () => {
      await record({ userId: 'user-1', staff: true });
      expect(carried()).toBeUndefined();
    });

    it('keeps nothing when the record failed', async () => {
      mocks.rpc.mockResolvedValue({ error: { message: 'boom', code: 'XX000' }, status: 500 });
      await expect(record({ userId: 'user-1' })).rejects.toThrow();
      expect(carried()).toBeUndefined();
    });
  });
});
