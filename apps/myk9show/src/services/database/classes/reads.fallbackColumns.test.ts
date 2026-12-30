import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  CLASS_AUTHENTICATED_COLUMN_SELECT,
  getAllClasses,
  getClassById,
  getClassesByTrialId,
} from './reads';

/**
 * MYK9-3769: with an empty class replica the readers fall back to PostgREST. A signed-in
 * reader must get the same columns the replica holds, or a saved judging time prints as
 * the AKC default (or blank) on the judge reports.
 */
const { selects, hasSession } = vi.hoisted(() => ({
  selects: [] as string[],
  hasSession: vi.fn(),
}));

vi.mock('../supabaseClient', () => {
  const chain: Record<string, unknown> = {};
  for (const method of ['eq', 'is', 'order']) chain[method] = () => chain;
  chain.maybeSingle = () => Promise.resolve({ data: null, error: null });
  chain.then = (resolve: (value: unknown) => void) => resolve({ data: [], error: null });
  return {
    supabase: {
      auth: { getSession: () => Promise.resolve({ data: { session: null } }) },
      from: () => ({
        select: (columns: string) => {
          selects.push(columns);
          return chain;
        },
      }),
    },
    createDatabaseError: (error: unknown) => error,
  };
});
vi.mock('../_shared/session', () => ({ hasAuthenticatedSession: hasSession }));
vi.mock('@/services/replication/ReplicatedClassesTable', () => ({
  replicatedClassesTable: {
    getAllOrThrow: () => Promise.resolve([]),
    getClassById: () => Promise.resolve(null),
    getClassesByTrial: () => Promise.resolve([]),
  },
}));
vi.mock('@/services/replication/ReplicatedTrialsTable', () => ({
  replicatedTrialsTable: { getAllOrThrow: () => Promise.resolve([]) },
}));
vi.mock('./entryCounts', () => ({
  loadEntryCountsByClassMap: () => Promise.resolve(new Map()),
}));

const readers = [
  ['the class list', () => getAllClasses()],
  ['one class', () => getClassById('class-1')],
  ['a trial’s classes', () => getClassesByTrialId('trial-1')],
] as const;

describe.each(readers)('the empty-replica fallback for %s', (_name, read) => {
  beforeEach(() => {
    selects.length = 0;
  });

  it('asks for the signed-in columns when signed in', async () => {
    hasSession.mockResolvedValue(true);
    await read();
    expect(selects.at(-1)).toContain(CLASS_AUTHENTICATED_COLUMN_SELECT);
  });

  it('asks only for the public columns when signed out', async () => {
    hasSession.mockResolvedValue(false);
    await read();
    expect(selects.at(-1)).not.toContain('judging_seconds_per_dog');
    expect(selects.at(-1)).not.toContain('has_blank');
  });
});
