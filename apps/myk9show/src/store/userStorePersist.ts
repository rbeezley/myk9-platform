import { createJSONStorage, type PersistOptions } from 'zustand/middleware';
import { getOptimalStorage } from '@/services/database/storage-adapter';
import type { UserStore } from './userStore';
import { mustStripContacts, stripPeopleContacts } from './userStoreContactRedaction';

export type SavedUserStore = Pick<
  UserStore,
  'users' | 'directoryIncomplete' | 'directoryStamp' | 'directoryAccess'
>;

export const userStorePersistOptions: PersistOptions<UserStore, SavedUserStore> = {
  name: 'myk9show-user-storage',
  storage: createJSONStorage(() => getOptimalStorage('users')),
  // Only persist the directory, not the UI state
  partialize: state => ({
    users: state.users,
    directoryIncomplete: state.directoryIncomplete,
    directoryStamp: state.directoryStamp,
    directoryAccess: state.directoryAccess,
  }),
  // Sync `people` from `users` after rehydration so the two arrays
  // are always in sync.  `people` is NOT persisted (redundant copy),
  // so without this merge it would stay as [] after rehydration while
  // `users` has the restored data — causing dropdowns that read from
  // `people` to appear empty.
  // MYK9-2255: a rehydration after a sign-out (this page, or one whose strip
  // failed) must not bring contact details back.
  merge: (persistedState, currentState) => {
    const persisted = persistedState as Partial<SavedUserStore>;
    const redact = mustStripContacts();
    const users =
      redact && persisted.users ? stripPeopleContacts(persisted.users) : persisted.users;
    return {
      ...currentState,
      ...persisted,
      ...(users && { users }),
      people: users ?? currentState.users,
      // A load that failed or came back short before hydration finished keeps its mark (MYK9-2253).
      directoryIncomplete: Boolean(
        currentState.directoryIncomplete || persisted.directoryIncomplete
      ),
    };
  },
  version: 1,
  migrate: persistedState => persistedState as SavedUserStore,
};
