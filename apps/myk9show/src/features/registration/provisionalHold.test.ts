import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadProvisionalHolds } from './provisionalHold';

const getTrialById = vi.fn();

vi.mock('@/services/replication', () => ({
  replicatedDogRegistrationsTable: { getRegistrationsForDogs: vi.fn(async () => []) },
  replicatedTrialsTable: { getTrialById: (id: string) => getTrialById(id) },
  replicatedClassesTable: {
    getClassById: vi.fn(async () => ({ name: 'Containers Novice' })),
  },
}));

const selections = [{ dogId: 'dog-1', trialId: 'trial-1', classIds: ['class-1'] }];

async function heldFor(registryId: string): Promise<boolean> {
  getTrialById.mockResolvedValue({ registryId, trialType: 'scent_work' });
  const isHeld = await loadProvisionalHolds(selections);
  return isHeld('dog-1', 'trial-1', 'class-1');
}

describe('loadProvisionalHolds', () => {
  beforeEach(() => {
    getTrialById.mockReset();
  });

  it('holds a numberless dog keyed offline into an AKC or UKC trial', async () => {
    expect(await heldFor('AKC')).toBe(true);
    expect(await heldFor('UKC')).toBe(true);
  });

  it('does not hold it in an ASCA trial (MYK9-3684)', async () => {
    expect(await heldFor('ASCA')).toBe(false);
  });
});
