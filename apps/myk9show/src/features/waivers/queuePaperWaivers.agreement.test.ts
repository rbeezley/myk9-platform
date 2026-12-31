import { beforeEach, describe, expect, it, vi } from 'vitest';

const queueMutation = vi.hoisted(() => vi.fn());
vi.mock('@/services/replication/sharedMutationManager', () => ({
  mutationManager: { queueMutation },
}));

import { queuePaperWaivers } from './queuePaperWaivers';

const signed = {
  acceptanceId: 'tick-1',
  agreementText: 'Wording.',
  acceptedAt: '2027-01-05T15:00:00Z',
  signers: { 'dog-1': 'owner-1' },
};

beforeEach(() => {
  queueMutation
    .mockReset()
    .mockResolvedValueOnce('agreement-write')
    .mockResolvedValue('waiver-write');
});

describe('queuePaperWaivers: the signed entry form (MYK9-3832)', () => {
  it('queues the agreement behind the dog, and the entries do not wait for it', async () => {
    const ids = await queuePaperWaivers({
      showId: 'show-1',
      dogIds: ['dog-1'],
      filing: { waiverVersionIds: [], entryAgreement: signed },
      dependsOn: ['dog-write'],
    });
    expect(ids).toEqual([]);
    expect(queueMutation).toHaveBeenCalledTimes(1);
    expect(queueMutation).toHaveBeenCalledWith(
      'entry_agreement_acceptances',
      'INSERT',
      expect.any(String),
      {
        p_acceptance_id: 'tick-1',
        p_show_id: 'show-1',
        p_dog_ids: ['dog-1'],
        p_method: 'paper',
        p_agreement_text: 'Wording.',
        p_signer_person_ids: ['owner-1'],
        p_accepted_at: '2027-01-05T15:00:00Z',
      },
      ['dog-write'],
      undefined,
      { name: 'record_entry_agreement' },
      true,
      undefined,
      'show-1'
    );
  });

  it('returns only the waiver writes for the entries to wait on', async () => {
    const ids = await queuePaperWaivers({
      showId: 'show-1',
      dogIds: ['dog-1'],
      filing: {
        waiverVersionIds: ['v-1'],
        signerPersonId: 'owner-1',
        entryAgreement: signed,
      },
      dependsOn: [],
    });
    expect(ids).toEqual(['waiver-write']);
  });
});
