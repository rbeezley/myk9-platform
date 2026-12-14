/** MYK9-3018: opening a show an exhibitor did not enter loads its armbands and judges once. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UserRole } from '@/types/auth-types';

const flags = vi.hoisted(() => ({
  replicationSkipPastShows: true,
  replicationAttendedShowsOnly: true,
}));
vi.mock('@/config/features', () => ({ features: flags }));
vi.mock('@myk9/core', () => ({ logger: { warn: vi.fn() } }));

const world = vi.hoisted(() => ({
  show: { status: 'published' } as { status: string },
  calls: [] as string[],
  ok: true,
}));
const result = () => (world.ok ? { success: true } : { success: false, error: 'offline' });
vi.mock('../ReplicatedShowsTable', () => ({
  replicatedShowsTable: { get: async () => world.show },
}));
vi.mock('../ReplicatedTrialsTable', () => ({ replicatedTrialsTable: {} }));
vi.mock('../ReplicatedClassesTable', () => ({ replicatedClassesTable: {} }));
vi.mock('../ReplicatedEntriesTable', () => ({ replicatedEntriesTable: {} }));
vi.mock('../ReplicatedArmbandsTable', () => ({
  replicatedArmbandsTable: {
    sync: async (scope: string) => {
      world.calls.push(`armbands:${scope}`);
      return result();
    },
  },
}));
vi.mock('../ReplicatedJudgeAssignmentsTable', () => ({
  replicatedJudgeAssignmentsTable: {
    sync: async (scope: string) => {
      world.calls.push(`judges:${scope}`);
      return result();
    },
  },
}));
vi.mock('@/features/offline-readiness/showStructureScopes', () => ({
  gatherShowStructureScopes: async () => ({
    trials: { hydrated: true },
    classes: { hydrated: true },
  }),
}));

import { ensureShowLoaded, resetPastShowLoaderForTests } from '../pastShowLoader';
import {
  getOpenedShowIds,
  resetAttendedShowsForTests,
  setSyncAccount,
} from '../attendedShowsFilter';

describe('ensureShowLoaded for an exhibitor-only account (MYK9-3018)', () => {
  beforeEach(() => {
    resetPastShowLoaderForTests();
    resetAttendedShowsForTests();
    localStorage.clear();
    flags.replicationAttendedShowsOnly = true;
    world.show = { status: 'published' };
    world.calls = [];
    world.ok = true;
    setSyncAccount({ authUserId: 'u1', roles: [UserRole.EXHIBITOR] });
  });

  it('loads the armbands and judges of an opened show once, and remembers it', async () => {
    await expect(ensureShowLoaded('s1', true)).resolves.toBe('loaded');
    expect(world.calls).toEqual(['armbands:s1', 'judges:s1']);
    expect(getOpenedShowIds().has('s1')).toBe(true);

    resetPastShowLoaderForTests();
    await expect(ensureShowLoaded('s1', true)).resolves.toBe('ready');
    expect(world.calls).toHaveLength(2);
  });

  it('loads nothing offline, for staff, or with the flag off', async () => {
    await expect(ensureShowLoaded('s1', false)).resolves.toBe('ready');
    setSyncAccount({ authUserId: 'u1', roles: [UserRole.SECRETARY] });
    resetPastShowLoaderForTests();
    await expect(ensureShowLoaded('s1', true)).resolves.toBe('ready');
    setSyncAccount({ authUserId: 'u1', roles: [UserRole.EXHIBITOR] });
    flags.replicationAttendedShowsOnly = false;
    resetPastShowLoaderForTests();
    await expect(ensureShowLoaded('s1', true)).resolves.toBe('ready');
    expect(world.calls).toEqual([]);
  });

  it('stays ready on a failed load and tries again on the next open', async () => {
    world.ok = false;
    await expect(ensureShowLoaded('s1', true)).resolves.toBe('ready');
    expect(getOpenedShowIds().has('s1')).toBe(false);

    world.ok = true;
    resetPastShowLoaderForTests();
    await expect(ensureShowLoaded('s1', true)).resolves.toBe('loaded');
  });
});
