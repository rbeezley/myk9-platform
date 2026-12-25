import type { User, JudgeInfo } from '@/types/user-types';

// Input types for creating/updating users
export interface UserInput {
  firstName: string;
  lastName: string;
  email?: string;
  phone?: string;
  address?: {
    street?: string;
    city?: string;
    state?: string;
    zipCode?: string;
    country?: string;
  };
  dogs?: string[]; // Changed to match User type - dog IDs only
  roles?: string[]; // User roles (chairman, secretary, admin, etc.)
  judgeInfo?: JudgeInfo; // Judge-specific data (qualifications, certifications, availability)
  emergencyContact?: {
    name: string;
    phone: string;
    relationship: string;
  };
}

// Backward compatibility alias
export type PersonInput = UserInput;

export interface UserStore {
  users: User[];
  // Backward compatibility property
  people: User[];
  isLoading: boolean;
  error: string | null;
  /**
   * MYK9-2253: the last refresh of the directory came back short of the server's
   * count, or failed, so the saved copy may be missing people. Saved with the copy,
   * so it is still known after an offline reload; a full load clears it.
   */
  directoryIncomplete: boolean;
  /** MYK9-3550: server stamp of the saved copy; null once anything else wrote it. */
  directoryStamp: string | null;
  /**
   * What the server answered on this page, which a saved copy read late must not undo:
   * 'partial' (a short load) may still take the people it missed. Not saved.
   */
  serverSaid: 'complete' | 'partial' | 'denied' | null;

  // Local-First Actions
  addUser: (userData: UserInput) => Promise<User>;
  updateUser: (id: string, updates: Partial<UserInput>) => Promise<User | null>;
  getUserById: (id: string) => User | null;

  // Data Management
  setUsers: (users: User[]) => void;
  loadUsers: (options?: {
    includeRoleLabels?: boolean;
    /** Signed-in account: keep the saved copy if the server confirms it (names only). */
    reuseSavedCopyFor?: string;
  }) => Promise<void>;
  /** MYK9-2255: drop contact details from the directory, in memory and saved. True once saved. */
  redactContacts: () => Promise<boolean>;

  // Sync Status
  getSyncStatus: (id: string) => 'synced' | 'pending' | 'error' | 'conflict';

  // Legacy methods for compatibility
  addUserLegacy: (user: User) => void;
  updateUserLegacy: (user: User) => void;
  removeUser: (id: string | number) => void;

  // Legacy aliases for backward compatibility
  addPersonLegacy: (person: User) => void;
  updatePersonLegacy: (person: User) => void;
  removePerson: (id: string | number) => void;
  getPersonById: (id: string) => User | null;
  setPeople: (people: User[]) => void;
  loadPeople: () => Promise<void>;

  // Dialog and selection state
  isAddUserDialogOpen: boolean;
  setIsAddUserDialogOpen: (open: boolean) => void;
  isEditUserDialogOpen: boolean;
  setIsEditUserDialogOpen: (open: boolean) => void;

  // Legacy aliases for dialog state
  isAddPersonDialogOpen: boolean;
  setIsAddPersonDialogOpen: (open: boolean) => void;
  isEditPersonDialogOpen: boolean;
  setIsEditPersonDialogOpen: (open: boolean) => void;
  isDeleteDialogOpen: boolean;
  setIsDeleteDialogOpen: (open: boolean) => void;
  isViewDetailsDialogOpen: boolean;
  setIsViewDetailsDialogOpen: (open: boolean) => void;
  selectedUser: User | null;
  setSelectedUser: (user: User | null) => void;

  // Legacy alias
  setSelectedPerson: (person: User | null) => void;

  // Cleanup
  reset?: () => void;
}
