import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  CLASS_AUTHENTICATED_COLUMN_SELECT,
  getAllClasses,
  getClassById,
  getClassesByTrialId,
} from './reads';

/**
 * MYK9-3794: with an empty class replica the readers fall back to PostgREST. A signed-in
 * reader must get the columns the replica holds, or a printed trial packet loses
 * `scores_on_paper` and with it the judges' join codes. Those columns are refused without a
 * live token, so a saved identity alone (a failed refresh) still asks for the public ones.
 */
const { selects, getSession } = vi.hoisted(() => ({
  selects: [] as string[],
  getSession: vi.fn(),
}));

vi.mock('../supabaseClient', async importOriginal => {
  const chain: Record<string, unknown> = {};
  for (const method of ['eq', 'is', 'order']) chain[method] = () => chain;
  chain.maybeSingle = () => Promise.resolve({ data: null, error: null });
  chain.then = (resolve: (value: unknown) => void) => resolve({ data: [], error: null });
  return {
    ...(await importOriginal<typeof import('../supabaseClient')>()),
    supabase: {
      auth: { getSession },
      from: () => ({
        select: (columns: string) => {
          selects.push(columns);
          return chain;
        },
      }),
    },
  };
});
// A saved identity, which is what keeps the replica in use when the token cannot be refreshed.
vi.mock('../_shared/session', () => ({ hasAuthenticatedSession: () => Promise.resolve(true) }));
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

  const askedWith = async (session: unknown) => {
    getSession.mockResolvedValue({ data: { session }, error: null });
    await read();
    return selects.at(-1);
  };

  it('asks for the signed-in columns with a live session', async () => {
    expect(await askedWith({ user: { id: 'u1' } })).toContain(CLASS_AUTHENTICATED_COLUMN_SELECT);
  });

  it.each([
    ['no live session', null],
    ['a ringside passcode session', { user: { id: 'u2', is_anonymous: true } }],
  ])('asks only for the public columns with %s', async (_label, session) => {
    const columns = await askedWith(session);
    expect(columns).toContain('judging_seconds_per_dog');
    expect(columns).not.toContain('scores_on_paper');
  });
});
