import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/queryClient';
import type { User } from '@/types/user-types';
import {
  getAllUsers,
  getUserById,
  getDeletedUserById,
  createUser,
  updateUser,
  permanentDeleteUser,
  searchUsers,
  getUsersByRole,
  getUsersWithDogCounts,
  getUsersStatistics,
  type PersonUpdate,
} from '@/services/database/users';
import type { DbUser, DbUserInsert } from '@/types/database-mappings';
import { fetchAdminUserListRows } from './adminUserListPaging';
import { fetchLiveMergesByPerson } from '@/features/personMerge/liveMerges';
import { PREMIUM_JUDGE_AFFILIATIONS_KEY } from '@/services/database/judges/judgeAffiliations';
import { logger } from '@/services/LoggingService';
import { ensureError } from '@myk9/core';
import { extractRoles } from '@/services/mappers/userMappers';

export interface AdminUser extends User {
  lastSignInAt: string | null;
  /** Set on a removed row whose retirement was a merge that is not undone (MYK9-3050). */
  mergedInto?: { keptPersonId: string; keptName: string } | undefined;
}

/**
 * What this mapper actually requires of a row: an id, and whatever else is
 * present. MYK9-570 replaced the `select('*')` reads on `people` with explicit
 * column lists (a star hides PII from the contract test), so the rows reaching
 * here are legitimately NARROWER than the full Row — a role picker selects no
 * date of birth on purpose. Typing the parameter as the whole Row would have
 * forced a cast at each of those call sites, which is exactly how a missing
 * column stops being visible to the compiler.
 */
export type MappableDbUser = Partial<DbUser> & Pick<DbUser, 'id'>;

// Database to UI mapper for User data
export const mapDbUserToUser = (dbUser: MappableDbUser): User => ({
  id: dbUser.id,
  firstName: dbUser.first_name || '',
  lastName: dbUser.last_name || '',
  email: dbUser.email || undefined,
  phone: dbUser.phone || undefined,
  streetAddress: dbUser.street_address || undefined,
  address: dbUser.street_address || undefined,
  city: dbUser.city || undefined,
  state: dbUser.state || undefined,
  zipCode: dbUser.zip_code || undefined,
  country: dbUser.country || undefined,
  judgeAffiliation: dbUser.judge_affiliation || undefined,
  profileImage: dbUser.profile_image || undefined,
  user_id: dbUser.auth_user_id || undefined,
  // MYK9-664: no dateOfBirth / juniorHandlerNumbers — they live in
  // `people_private`, not on the row this maps (see personPrivate.ts).
  roles: extractRoles(dbUser as unknown as Record<string, unknown>),
  createdAt: dbUser.created_at ? new Date(dbUser.created_at) : undefined,
  updatedAt: dbUser.updated_at ? new Date(dbUser.updated_at) : undefined,
  status: (dbUser.status as 'active' | 'suspended') || 'active',
  deletedAt: dbUser.deleted_at || undefined,
  deletedBy: dbUser.deleted_by || undefined,
});

// UI to Database mapper for User updates
export const mapUserToDbUpdate = (user: Partial<User>): PersonUpdate => {
  const dbUpdate: PersonUpdate = {};

  if (user.firstName !== undefined) dbUpdate.first_name = user.firstName;
  if (user.lastName !== undefined) dbUpdate.last_name = user.lastName;
  if (user.email !== undefined) dbUpdate.email = user.email;
  if (user.phone !== undefined) dbUpdate.phone = user.phone;
  // Support both `address` and `streetAddress` fields (User type has both)
  const streetValue = user.address ?? user.streetAddress;
  if (streetValue !== undefined) dbUpdate.street_address = streetValue;
  if (user.city !== undefined) dbUpdate.city = user.city;
  if (user.state !== undefined) dbUpdate.state = user.state;
  if (user.zipCode !== undefined) dbUpdate.zip_code = user.zipCode;
  if (user.country !== undefined) dbUpdate.country = user.country;
  // MYK9-2292: an empty string clears it (the save function stores a blank as NULL).
  if (user.judgeAffiliation !== undefined) dbUpdate.judge_affiliation = user.judgeAffiliation;
  if (user.profileImage !== undefined) dbUpdate.profile_image = user.profileImage;
  // MYK9-570 / MYK9-664: written to `people_private` by `updateUser` through
  // the RPC. An empty string clears the date. The numbers are a MERGE patch: a
  // blank value removes that registry's number, an absent key keeps it.
  if (user.dateOfBirth !== undefined) dbUpdate.date_of_birth = user.dateOfBirth || null;
  if (user.juniorHandlerNumbers !== undefined)
    dbUpdate.junior_handler_numbers = user.juniorHandlerNumbers;
  // roles are managed via user_roles table, not the people table (people.roles was dropped in migration 066)
  if (user.status !== undefined) dbUpdate.status = user.status;

  return dbUpdate;
};

// User database service implementation
const UserService = {
  getAll: async (): Promise<User[]> => {
    const result = await getAllUsers();
    if (result.error) {
      throw new Error(result.error.message);
    }
    // getAllUsers now selects an explicit column allowlist (SA-008), so its rows
    // are a subset of the full DbUser Row; mapDbUserToUser only reads allowlisted
    // columns. Cast mirrors the existing pattern below.
    return result.data.map(row => mapDbUserToUser(row as unknown as DbUser));
  },

  getById: async (id: string): Promise<User | null> => {
    const result = await getUserById(id);
    if (result.error) {
      throw new Error(result.error.message);
    }
    return result.data ? mapDbUserToUser(result.data) : null;
  },

  getByRole: async (role: string): Promise<User[]> => {
    const result = await getUsersByRole(role);
    if (result.error) {
      throw new Error(result.error.message);
    }
    return result.data.map(mapDbUserToUser);
  },

  search: async (searchTerm: string): Promise<User[]> => {
    const result = await searchUsers(searchTerm);
    if (result.error) {
      throw new Error(result.error.message);
    }
    return result.data.map(mapDbUserToUser);
  },

  create: async (userData: DbUserInsert): Promise<User> => {
    const result = await createUser(userData);
    if (result.error) {
      // Deliberately not carrying the code, unlike `update` below (MYK9-175).
      // The only caller, CreateUserDialog, never reads it: it matches
      // /duplicate key|already exists|23505/ against String(error) and
      // substitutes its own copy, which works on the translated and the raw
      // message alike. Add the code here if a caller ever needs to branch on it.
      throw new Error(result.error.message);
    }
    return mapDbUserToUser(result.data);
  },

  update: async (id: string, updates: Partial<User>): Promise<User> => {
    const dbUpdates = mapUserToDbUpdate(updates);
    const result = await updateUser(id, dbUpdates);
    if (result.error) {
      // Carry the code, not just the message: `getUserFriendlyError` maps by
      // code in production and discards the message, so a bare `new Error`
      // turns an actionable refusal into "Failed to update user" (MYK9-136).
      throw Object.assign(new Error(result.error.message), { code: result.error.code });
    }
    return mapDbUserToUser(result.data);
  },

  /** Resolves to the server's warning when the delete was only partial. */
  permanentDelete: async (id: string): Promise<string | undefined> => {
    const result = await permanentDeleteUser(id);
    if (result.error) {
      interface ErrorWithDatabaseMetadata extends Error {
        code?: string;
        details?: string;
      }
      const error = new Error(result.error.message) as ErrorWithDatabaseMetadata;
      if (result.error.code !== undefined) {
        error.code = result.error.code;
      }
      if (result.error.details !== undefined) {
        error.details = result.error.details;
      }
      throw error;
    }
    return result.data?.warning;
  },

  getWithDogCounts: async () => {
    const result = await getUsersWithDogCounts();
    if (result.error) {
      throw new Error(result.error.message);
    }
    return result.data;
  },

  getStatistics: async () => {
    const result = await getUsersStatistics();
    if (result.error) {
      throw new Error(result.error.message);
    }
    return result.data;
  },
};

// Query hooks
export function useUsersQuery() {
  return useQuery({
    queryKey: queryKeys.users.all,
    queryFn: UserService.getAll,
    staleTime: 5 * 60 * 1000,
  });
}

export function useAdminUsersQuery(showDeleted: boolean) {
  return useQuery({
    queryKey: [...queryKeys.users.all, 'admin', { showDeleted }],
    queryFn: async (): Promise<AdminUser[]> => {
      try {
        const data = await fetchAdminUserListRows(showDeleted);
        // Removed rows only: a merged-away record reads "Merged into X", not "Removed".
        const merges = showDeleted ? await fetchLiveMergesByPerson() : new Map();

        return data.map((row: Record<string, unknown>): AdminUser => {
          const person = mapDbUserToUser(row as unknown as DbUser);
          return {
            ...person,
            lastSignInAt: (row.last_sign_in_at as string) || null,
            mergedInto: person.deletedAt ? merges.get(person.id) : undefined,
          };
        });
      } catch (err) {
        const error = ensureError(err);
        logger.error('Failed to fetch admin user list', 'query', {}, error);
        throw error;
      }
    },
  });
}

export function useUserQuery(id: string) {
  return useQuery({
    queryKey: queryKeys.users.detail(id),
    queryFn: () => UserService.getById(id),
    enabled: !!id,
  });
}

/**
 * The record of a person who has been REMOVED.
 *
 * Separate from `useUserQuery` because it is a different read path with a
 * different audience: `getUserById` filters `deleted_at IS NULL`, and the RLS
 * behind it hides removed people from every role, so the only way to see one is
 * the admin-gated RPC. Pass `enabled` false for viewers who have no business
 * seeing removed people — the RPC refuses them anyway, but asking is noise.
 *
 * Resolves to null for a live person or an unknown id, so a caller can treat
 * "not removed" and "not there" the same way.
 */
export function useDeletedUserQuery(id: string, enabled = true) {
  return useQuery({
    queryKey: [...queryKeys.users.detail(id), 'deleted'],
    queryFn: async (): Promise<User | null> => {
      const { data, error } = await getDeletedUserById(id);
      if (error) throw error;
      return data ? mapDbUserToUser(data as unknown as DbUser) : null;
    },
    enabled: !!id && enabled,
  });
}

export function useUsersByRoleQuery(role: string) {
  return useQuery({
    queryKey: queryKeys.users.byRole(role),
    queryFn: () => UserService.getByRole(role),
    enabled: !!role,
  });
}

export function useUsersSearchQuery(searchTerm: string) {
  return useQuery({
    queryKey: queryKeys.users.search(searchTerm),
    queryFn: () => UserService.search(searchTerm),
    enabled: !!searchTerm && searchTerm.length >= 2,
  });
}

export function useUsersWithDogCountsQuery() {
  return useQuery({
    queryKey: queryKeys.users.withDogCounts(),
    queryFn: UserService.getWithDogCounts,
  });
}

export function useUsersStatisticsQuery() {
  return useQuery({
    queryKey: queryKeys.users.statistics(),
    queryFn: UserService.getStatistics,
  });
}

/**
 * The save's result is a plain `people` row: no roles, no qualifications. Carries the cached
 * person's across, so what makes them a judge survives the save.
 */
function keepJudgeEligibility(previous: User | null | undefined, saved: User): User {
  if (!previous) return saved;
  return {
    ...saved,
    roles: saved.roles?.length ? saved.roles : previous.roles,
    judgeQualifications: saved.judgeQualifications?.length
      ? saved.judgeQualifications
      : previous.judgeQualifications,
  };
}

// Mutation hooks
export function useCreateUserMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: UserService.create,
    onSuccess: newUser => {
      queryClient.invalidateQueries({ queryKey: queryKeys.users.all });

      queryClient.setQueryData(queryKeys.users.all, (oldData: User[] | undefined) => {
        if (!oldData) return [newUser];
        return [...oldData, newUser];
      });

      // useAdminUsersQuery reads [...users.all, 'admin', { showDeleted }], which
      // the exact-key invalidate above does not reach — so a newly created user
      // stayed missing from /admin/users until something else refetched.
      // useUpdateUserMutation already does this.
      queryClient.invalidateQueries({ queryKey: [...queryKeys.users.all, 'admin'] });
    },
  });
}

export function useUpdateUserMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    // Offline, the save is refused with a reconnect message (MYK9-1090); an
    // 'online' mutation would pause silently instead.
    networkMode: 'always',
    mutationFn: ({ id, updates }: { id: string; updates: Partial<User> }) =>
      UserService.update(id, updates),
    onSuccess: (savedUser: User) => {
      // The save returns a plain `people` row with no roles or qualifications. Keep the cached
      // person's, or the edit panel loses whether this is a judge (MYK9-2292).
      const previous = queryClient.getQueryData<User | null>(queryKeys.users.detail(savedUser.id));
      const updatedUser = keepJudgeEligibility(previous, savedUser);
      queryClient.setQueryData(queryKeys.users.detail(updatedUser.id), updatedUser);

      queryClient.setQueryData(queryKeys.users.all, (oldData: User[] | undefined) => {
        if (!oldData) return [updatedUser];
        return oldData.map(user =>
          user.id === updatedUser.id ? keepJudgeEligibility(user, savedUser) : user
        );
      });
      // MYK9-2292: the premium checklist reads each judge's affiliation from the person.
      queryClient.invalidateQueries({ queryKey: [PREMIUM_JUDGE_AFFILIATIONS_KEY] });

      queryClient.invalidateQueries({ queryKey: [...queryKeys.users.all, 'admin'] });
    },
  });
}

export function usePermanentDeleteUserMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id }: { id: string }) => UserService.permanentDelete(id),
    onSuccess: (_, variables) => {
      const deletedId = variables.id;
      queryClient.removeQueries({ queryKey: queryKeys.users.detail(deletedId) });

      queryClient.setQueryData(queryKeys.users.all, (oldData: User[] | undefined) => {
        if (!oldData) return [];
        return oldData.filter(user => user.id !== deletedId);
      });
    },
  });
}

// Optimistic update hooks
export function useOptimisticUpdateUser() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, updates }: { id: string; updates: Partial<User> }) =>
      UserService.update(id, updates),
    onMutate: async ({ id, updates }) => {
      await queryClient.cancelQueries({ queryKey: queryKeys.users.detail(id) });
      await queryClient.cancelQueries({ queryKey: queryKeys.users.all });

      const previousUser = queryClient.getQueryData(queryKeys.users.detail(id));
      const previousUsers = queryClient.getQueryData(queryKeys.users.all);

      if (previousUser) {
        const optimisticUser = { ...(previousUser as User), ...updates };
        queryClient.setQueryData(queryKeys.users.detail(id), optimisticUser);

        queryClient.setQueryData(queryKeys.users.all, (oldData: User[] | undefined) => {
          if (!oldData) return [optimisticUser];
          return oldData.map(user => (user.id === id ? optimisticUser : user));
        });
      }

      return { previousUser, previousUsers };
    },
    onError: (_err, variables, context) => {
      if (context?.previousUser) {
        queryClient.setQueryData(queryKeys.users.detail(variables.id), context.previousUser);
      }
      if (context?.previousUsers) {
        queryClient.setQueryData(queryKeys.users.all, context.previousUsers);
      }
    },
    onSettled: (_data, _error, variables) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.users.detail(variables.id) });
      queryClient.invalidateQueries({ queryKey: queryKeys.users.all });
    },
  });
}
