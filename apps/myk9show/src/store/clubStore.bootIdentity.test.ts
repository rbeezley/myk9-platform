/**
 * MYK9-2168 (Codex round 6): before auth's first notification, the clubs store
 * names its viewer the way useAuth does (MYK9-1992). A network-class failure to
 * read the session keeps the persisted user; a definitive auth error is nobody.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthRetryableFetchError } from '@supabase/supabase-js';

const replication = vi.hoisted(() => ({
  getAllClubs: vi.fn(),
  sync: vi.fn(),
  subscribe: vi.fn(),
  requestFullSync: vi.fn(),
}));
const auth = vi.hoisted(() => ({ getSession: vi.fn(), onAuthStateChange: vi.fn() }));

vi.mock('@/services/replication', () => ({ replicatedClubsTable: replication }));
vi.mock('@/services/LoggingService', () => ({ logger: { warn: vi.fn(), error: vi.fn() } }));
vi.mock('@/services/database/supabaseClient', () => ({ supabase: { auth } }));

import { deriveDefaultAuthStorageKey } from '@/services/database/persistedAuthUserId';
import { resetClubReadinessForTests, useClubStore } from './clubStore';

/** The session auth-js keeps in storage, naming the account offline reads fall back to. */
function persistSavedAccount() {
  const key = deriveDefaultAuthStorageKey(import.meta.env.VITE_SUPABASE_URL || '');
  window.localStorage.setItem(
    key,
    JSON.stringify({
      refresh_token: 'refresh',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: 'saved-account' },
    })
  );
}

describe('clubStore boot identity (MYK9-2168)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    persistSavedAccount();
    replication.getAllClubs.mockResolvedValue([]);
    useClubStore.setState({ clubs: [], isLoading: false, error: null });
    resetClubReadinessForTests(); // no auth notification yet
  });

  it('a session read that fails on the network keeps the saved account', async () => {
    auth.getSession.mockResolvedValue({
      data: { session: null },
      error: new AuthRetryableFetchError('offline', 0),
    });
    await useClubStore.getState().loadClubs();
    expect(replication.getAllClubs).toHaveBeenCalledWith('saved-account');
  });

  it('a session read that throws a network error keeps the saved account', async () => {
    auth.getSession.mockRejectedValue(new TypeError('Failed to fetch'));
    await useClubStore.getState().loadClubs();
    expect(replication.getAllClubs).toHaveBeenCalledWith('saved-account');
  });

  it('a definitive auth error reads for nobody', async () => {
    auth.getSession.mockResolvedValue({
      data: { session: null },
      error: new Error('invalid_grant'),
    });
    await useClubStore.getState().loadClubs();
    expect(replication.getAllClubs).not.toHaveBeenCalled();
    expect(useClubStore.getState().clubs).toEqual([]);
  });
});
