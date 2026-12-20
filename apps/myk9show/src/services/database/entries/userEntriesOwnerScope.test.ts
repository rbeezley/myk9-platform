import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getAllDogs } = vi.hoisted(() => ({ getAllDogs: vi.fn() }));

vi.mock('@/services/replication/ReplicatedDogsTable', () => ({
  replicatedDogsTable: { getAllDogs },
}));

import { buildOwnEntryPrefilter } from './userEntriesOwnerScope';

describe('buildOwnEntryPrefilter (MYK9-3261)', () => {
  beforeEach(() => {
    getAllDogs.mockReset();
    getAllDogs.mockResolvedValue([]);
  });

  it('pushes handler and owned dog ids down to the entries columns', async () => {
    getAllDogs.mockResolvedValue([
      { id: 'dog-1', ownerId: 'person-1' },
      { id: 'dog-2', ownerId: 'person-1' },
      { id: 'dog-3', ownerId: 'someone-else' },
    ]);
    expect(await buildOwnEntryPrefilter('person-1')).toBe(
      'handler_id.eq.person-1,dog_id.in.(dog-1,dog-2)'
    );
  });

  it('keeps only the handler arm for a person who owns no dogs', async () => {
    expect(await buildOwnEntryPrefilter('person-1')).toBe('handler_id.eq.person-1');
  });

  it('falls back to the unfiltered read when the device copy cannot be read', async () => {
    getAllDogs.mockRejectedValue(new Error('idb closed'));
    expect(await buildOwnEntryPrefilter('person-1')).toBeNull();
  });

  it('falls back when the dog list is too long for a URL', async () => {
    getAllDogs.mockResolvedValue(
      Array.from({ length: 151 }, (_, i) => ({ id: `d${i}`, ownerId: 'person-1' }))
    );
    expect(await buildOwnEntryPrefilter('person-1')).toBeNull();
  });

  it('falls back without a person id', async () => {
    expect(await buildOwnEntryPrefilter('')).toBeNull();
  });
});
