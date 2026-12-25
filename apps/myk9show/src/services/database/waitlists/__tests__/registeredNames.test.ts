import { describe, it, expect, vi, afterEach } from 'vitest';
import { getRegisteredNamesByDog } from '../reads';
import { replicatedDogRegistrationsTable } from '@/services/replication/ReplicatedDogRegistrationsTable';

describe('getRegisteredNamesByDog', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("groups every registration's name under its dog and skips unnamed ones", async () => {
    const read = vi
      .spyOn(replicatedDogRegistrationsTable, 'getRegistrationsForDogs')
      .mockResolvedValue([
        { dog_id: 'dog-1', registered_name: 'Akc Name' },
        { dog_id: 'dog-1', registered_name: 'Ukc Name' },
        { dog_id: 'dog-2', registered_name: null },
      ]);

    const names = await getRegisteredNamesByDog(['dog-1', 'dog-2']);

    expect(read).toHaveBeenCalledWith(['dog-1', 'dog-2']);
    expect([...names]).toEqual([['dog-1', ['Akc Name', 'Ukc Name']]]);
  });
});
