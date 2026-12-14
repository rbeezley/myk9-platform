/** MYK9-3018: opening a show an exhibitor did not enter loads its armbands once. */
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
    sync: async () => {
      world.calls.push('armbands');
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

  it('remembers an opened show and runs the background sync once, without waiting on it', async () => {
    await expect(ensureShowLoaded('s1', true)).resolves.toBe('ready');
    await vi.waitFor(() => expect(world.calls).toEqual(['armbands']));
    expect(getOpenedShowIds().has('s1')).toBe(true);

    resetPastShowLoaderForTests();
    await expect(ensureShowLoaded('s1', true)).resolves.toBe('ready');
    expect(world.calls).toHaveLength(1);
  });

  it('does nothing offline, for staff, or with the flag off', async () => {
    await ensureShowLoaded('s1', false);
    setSyncAccount({ authUserId: 'u1', roles: [UserRole.SECRETARY] });
    resetPastShowLoaderForTests();
    await ensureShowLoaded('s1', true);
    setSyncAccount({ authUserId: 'u1', roles: [UserRole.EXHIBITOR] });
    flags.replicationAttendedShowsOnly = false;
    resetPastShowLoaderForTests();
    await ensureShowLoaded('s1', true);
    expect(world.calls).toEqual([]);
    expect(getOpenedShowIds().size).toBe(0);
  });

  it('stays ready when the background sync fails, and keeps the show for the next pass', async () => {
    world.ok = false;
    await expect(ensureShowLoaded('s1', true)).resolves.toBe('ready');
    await vi.waitFor(() => expect(world.calls).toHaveLength(1));
    expect(getOpenedShowIds().has('s1')).toBe(true);
  });
});

describe('rememberOpenedShows (MYK9-3018)', () => {
  it('reports whether a show was newly remembered, so the caller backfills only then', async () => {
    const { rememberOpenedShows } = await import('../attendedShowsFilter');
    resetAttendedShowsForTests();
    localStorage.clear();
    setSyncAccount({ authUserId: 'u1', roles: [UserRole.EXHIBITOR] });
    expect(rememberOpenedShows(['s1', ''])).toBe(true);
    expect(rememberOpenedShows(['s1'])).toBe(false);
    expect(rememberOpenedShows(['s2'])).toBe(true);
  });
});
