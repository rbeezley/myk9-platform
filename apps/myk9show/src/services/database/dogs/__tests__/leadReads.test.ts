// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createDatabaseError } from '@/services/database/databaseError';
import { PRIORITY_HEADER } from '@/services/database/requestScheduler/requestClass';

/**
 * MYK9-3883: the entry form waits on the exhibitor's dogs, so their three reads (dogs, their
 * registrations, owner names) queue ahead of the rest of the page. A whole staff roster does not.
 */
const { tagged } = vi.hoisted(() => ({ tagged: [] as string[] }));

vi.mock('@/services/replication/ReplicatedDogsTable', () => ({ replicatedDogsTable: {} }));
vi.mock('@/services/replication/ReplicatedDogRegistrationsTable', () => ({
  replicatedDogRegistrationsTable: {
    getRegistrationsForDogs: vi.fn(async () => []),
    getUnsentWorkForDogs: vi.fn(async () => []),
  },
}));

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    from: (table: string) => ({
      select: () => {
        const rows = table === 'dogs' ? [{ id: 'dog-1', name: 'Bree', owner_id: 'person-1' }] : [];
        let after: string | undefined;
        const chain: Record<string, unknown> = {
          then: (resolve: (value: unknown) => unknown) =>
            resolve({ data: after ? [] : rows, error: null }),
          setHeader: (name: string, value: string) => {
            if (name === PRIORITY_HEADER) tagged.push(`${table}:${value}`);
            return chain;
          },
        };
        for (const method of ['eq', 'or', 'is', 'in', 'order', 'limit'])
          chain[method] = () => chain;
        chain.gt = (_column: string, value: string) => {
          after = value;
          return chain;
        };
        return chain;
      },
    }),
  },
  logQuery: vi.fn(),
  createDatabaseError,
}));

import { getAllDogs } from '@/services/database/dogs';

describe('the dog roster reads that lead the queue (MYK9-3883)', () => {
  beforeEach(() => {
    tagged.length = 0;
  });

  it("tags an exhibitor's own dogs, their registrations and owner names", async () => {
    await getAllDogs('person-1');
    expect([...tagged].sort()).toEqual(['dog_registrations:first', 'dogs:first', 'people:first']);
  });

  it('leaves a whole staff roster at the normal priority', async () => {
    await getAllDogs('person-1', true);
    expect(tagged).toEqual([]);
  });
});
