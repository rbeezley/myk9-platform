import { describe, it, expect, vi } from 'vitest';
import { UserRole } from '@/types/auth-types';
import {
  shouldLoadPeopleDirectory,
  shouldPurgePersistedPeople,
  keepPeopleDirectoryPurged,
  areRolesResolved,
  PEOPLE_DIRECTORY_ROLES,
} from './peopleDirectoryAccess';

/** In-memory fake of the persisted people store for purge tests. */
function makeFakeStore(initialCount = 0) {
  let count = initialCount;
  const listeners = new Set<() => void>();
  const clearPeople = vi.fn(() => {
    count = 0;
    listeners.forEach(l => l());
  });
  return {
    getPeopleCount: () => count,
    clearPeople,
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    /** simulate async IndexedDB rehydration repopulating the directory */
    hydrate: (n: number) => {
      count = n;
      listeners.forEach(l => l());
    },
    currentCount: () => count,
  };
}

describe('shouldLoadPeopleDirectory (SA-008 fetch gate)', () => {
  it('returns false for a plain exhibitor session (no people fetch at login)', () => {
    expect(shouldLoadPeopleDirectory([UserRole.EXHIBITOR])).toBe(false);
  });

  it('returns false for judge/steward-only sessions (they score via ringside, not userStore)', () => {
    expect(shouldLoadPeopleDirectory([UserRole.JUDGE])).toBe(false);
    expect(shouldLoadPeopleDirectory([UserRole.STEWARD])).toBe(false);
    expect(shouldLoadPeopleDirectory([UserRole.JUDGE, UserRole.EXHIBITOR])).toBe(false);
  });

  it('returns false for empty / null / undefined roles', () => {
    expect(shouldLoadPeopleDirectory([])).toBe(false);
    expect(shouldLoadPeopleDirectory(null)).toBe(false);
    expect(shouldLoadPeopleDirectory(undefined)).toBe(false);
  });

  it('returns true for each management role that renders a people directory', () => {
    expect(shouldLoadPeopleDirectory([UserRole.SITE_ADMIN])).toBe(true);
    expect(shouldLoadPeopleDirectory([UserRole.SECRETARY])).toBe(true);
    expect(shouldLoadPeopleDirectory([UserRole.CLUB_ADMIN])).toBe(true);
  });

  // MYK9-3350: `can_read_dog_directory()` does not admit a chairman, so a former
  // secretary who is still a chairman must be treated as having no access.
  it('returns false for a chairman, whom the database does not let read the directory', () => {
    expect(shouldLoadPeopleDirectory([UserRole.CHAIRMAN])).toBe(false);
    expect(shouldLoadPeopleDirectory([UserRole.CHAIRMAN, UserRole.EXHIBITOR])).toBe(false);
  });

  it('returns true for a mixed exhibitor+secretary session (management role wins)', () => {
    expect(shouldLoadPeopleDirectory([UserRole.EXHIBITOR, UserRole.SECRETARY])).toBe(true);
  });

  it('accepts raw role strings (roles arrive as string enum values)', () => {
    expect(shouldLoadPeopleDirectory(['secretary'])).toBe(true);
    expect(shouldLoadPeopleDirectory(['exhibitor'])).toBe(false);
  });

  it('PEOPLE_DIRECTORY_ROLES excludes exhibitor/judge/steward', () => {
    expect(PEOPLE_DIRECTORY_ROLES).not.toContain(UserRole.EXHIBITOR);
    expect(PEOPLE_DIRECTORY_ROLES).not.toContain(UserRole.JUDGE);
    expect(PEOPLE_DIRECTORY_ROLES).not.toContain(UserRole.STEWARD);
    expect(PEOPLE_DIRECTORY_ROLES).not.toContain(UserRole.CHAIRMAN);
  });
});

describe('shouldPurgePersistedPeople (SA-008 persistence guard)', () => {
  it('purges when a non-management session has persisted people and roles resolved', () => {
    expect(
      shouldPurgePersistedPeople({
        rolesResolved: true,
        canLoadDirectory: false,
        hasPersistedPeople: true,
      })
    ).toBe(true);
  });

  it('does NOT purge while roles are still resolving (avoids clobbering RBAC window)', () => {
    expect(
      shouldPurgePersistedPeople({
        rolesResolved: false,
        canLoadDirectory: false,
        hasPersistedPeople: true,
      })
    ).toBe(false);
  });

  it('does NOT purge for a management session (it will load/keep the directory)', () => {
    expect(
      shouldPurgePersistedPeople({
        rolesResolved: true,
        canLoadDirectory: true,
        hasPersistedPeople: true,
      })
    ).toBe(false);
  });

  it('does NOT purge when nothing is persisted (no-op)', () => {
    expect(
      shouldPurgePersistedPeople({
        rolesResolved: true,
        canLoadDirectory: false,
        hasPersistedPeople: false,
      })
    ).toBe(false);
  });
});

describe('keepPeopleDirectoryPurged (SA-008 hydration-safe purge)', () => {
  const gated = { rolesResolved: true, canLoadDirectory: false };

  it('purges immediately when data is already present for a gated session', () => {
    const store = makeFakeStore(5);
    keepPeopleDirectoryPurged(store, gated);
    expect(store.clearPeople).toHaveBeenCalled();
    expect(store.currentCount()).toBe(0);
  });

  it('purges on later async rehydration (the pre-hydration snapshot race)', () => {
    const store = makeFakeStore(0); // starts empty (pre-hydration)
    keepPeopleDirectoryPurged(store, gated);
    expect(store.clearPeople).not.toHaveBeenCalled();

    store.hydrate(7); // IndexedDB restores the directory after mount
    expect(store.clearPeople).toHaveBeenCalled();
    expect(store.currentCount()).toBe(0);
  });

  it('does NOT purge for a management session even on rehydration', () => {
    const store = makeFakeStore(0);
    keepPeopleDirectoryPurged(store, { rolesResolved: true, canLoadDirectory: true });
    store.hydrate(7);
    expect(store.clearPeople).not.toHaveBeenCalled();
    expect(store.currentCount()).toBe(7);
  });

  it('stops purging after unsubscribe', () => {
    const store = makeFakeStore(0);
    const stop = keepPeopleDirectoryPurged(store, gated);
    stop();
    store.hydrate(7);
    expect(store.clearPeople).not.toHaveBeenCalled();
    expect(store.currentCount()).toBe(7);
  });
});

describe('access removed while a chairman role remains (MYK9-3350)', () => {
  it('removes the saved directory without any reload, so it works offline', () => {
    const store = makeFakeStore(5);
    keepPeopleDirectoryPurged(store, {
      rolesResolved: true,
      canLoadDirectory: shouldLoadPeopleDirectory([UserRole.CHAIRMAN]),
    });
    expect(store.currentCount()).toBe(0);
  });
});

describe('areRolesResolved (SA-008 auth-window guard)', () => {
  it('is false during the initial auth window (roles not loaded yet, userWithRoles null)', () => {
    // rbacLoading can be false before AuthContext populates userWithRoles —
    // treating that as resolved would purge a returning manager's directory.
    expect(areRolesResolved({ rbacLoading: false, hasUserWithRoles: false })).toBe(false);
  });

  it('is false while RBAC is actively loading', () => {
    expect(areRolesResolved({ rbacLoading: true, hasUserWithRoles: false })).toBe(false);
    expect(areRolesResolved({ rbacLoading: true, hasUserWithRoles: true })).toBe(false);
  });

  it('is true only once RBAC finished AND userWithRoles is present', () => {
    expect(areRolesResolved({ rbacLoading: false, hasUserWithRoles: true })).toBe(true);
  });
});
