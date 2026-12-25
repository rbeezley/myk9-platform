import { describe, it, expect, vi, afterEach } from 'vitest';
import type { WaitlistEntry } from '../reads';
import { withRegisteredNames } from '../registeredNames';
import { replicatedDogRegistrationsTable } from '@/services/replication/ReplicatedDogRegistrationsTable';

vi.mock('@/services/LoggingService', () => ({
  logger: { error: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn() },
}));

const row = (dogId: string) =>
  ({ dog_id: dogId, dog: { id: dogId, name: 'Rex', call_name: 'Rex' } }) as WaitlistEntry;

describe('withRegisteredNames', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("puts every registration's name on its dog", async () => {
    const read = vi
      .spyOn(replicatedDogRegistrationsTable, 'getRegistrationsForDogs')
      .mockResolvedValue([
        { dog_id: 'dog-1', registered_name: 'Akc Name' },
        { dog_id: 'dog-1', registered_name: 'Ukc Name' },
        { dog_id: 'dog-2', registered_name: null },
      ]);

    const rows = await withRegisteredNames([row('dog-1'), row('dog-2'), row('dog-1')]);

    expect(read).toHaveBeenCalledWith(['dog-1', 'dog-2']);
    expect(rows.map(r => r.dog?.registered_names)).toEqual([
      ['Akc Name', 'Ukc Name'],
      [],
      ['Akc Name', 'Ukc Name'],
    ]);
  });

  it('keeps the list when the registrations cannot be read', async () => {
    vi.spyOn(replicatedDogRegistrationsTable, 'getRegistrationsForDogs').mockRejectedValue(
      new Error('no store')
    );
    const rows = [row('dog-1')];

    await expect(withRegisteredNames(rows)).resolves.toBe(rows);
  });
});
