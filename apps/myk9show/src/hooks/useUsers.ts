import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/queryClient';
import { UserRole } from '@/types/auth-types';
import type { User } from '@/types/user-types';
import { getAllUsers, createUser, updateUser, deleteUser } from '@/services/database/users';
import { mapDatabaseToUser } from '@/services/mappers/userMappers';
import { rbacService } from '@/services/rbac';
import { PREMIUM_JUDGE_AFFILIATIONS_KEY } from '@/services/database/judges/judgeAffiliations';

export function useUsers() {
  return useQuery<User[]>({
    queryKey: queryKeys.users.all,
    queryFn: async () => {
      const { data, error } = await getAllUsers();
      if (error) throw new Error(error.message);
      return data.map(mapDatabaseToUser);
    },
  });
}

export function useAddPerson() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (person: User): Promise<User> => {
      const { data, error } = await createUser({
        first_name: person.firstName,
        last_name: person.lastName,
        email: person.email || null,
        phone: person.phone || null,
        street_address: person.streetAddress || null,
        city: person.city || null,
        state: person.state || null,
        zip_code: person.zipCode || null,
      });
      if (error || !data) throw new Error(error?.message || 'Failed to create user');

      const newPersonId = (data as Record<string, unknown>).id as string;
      const roles = person.roles?.length ? person.roles : [UserRole.EXHIBITOR];
      try {
        await Promise.all(
          roles.map(roleName => rbacService.assignRole({ userId: newPersonId, roleName }))
        );
      } catch (roleError) {
        // Do not leave a person that the caller was told failed to create.
        const { error: rollbackError } = await deleteUser(newPersonId);
        if (rollbackError) {
          throw new Error(
            `Role assignment failed and user rollback failed: ${rollbackError.message}`
          );
        }
        throw roleError;
      }

      return mapDatabaseToUser(data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.users.all });
    },
  });
}

export function useUpdatePerson() {
  const queryClient = useQueryClient();
  return useMutation({
    // Offline, the save is refused with a reconnect message (MYK9-1090); an
    // 'online' mutation would pause silently instead.
    networkMode: 'always',
    mutationFn: async (person: User): Promise<User> => {
      // Support both `address` and `streetAddress` fields (User type has both)
      const streetValue = person.address || person.streetAddress || null;
      const { data, error } = await updateUser(person.id, {
        first_name: person.firstName,
        last_name: person.lastName,
        email: person.email || null,
        phone: person.phone || null,
        street_address: streetValue,
        city: person.city || null,
        state: person.state || null,
        zip_code: person.zipCode || null,
        profile_image: person.profileImage || null,
        // MYK9-2292: only when the caller set it; absent means leave what is stored.
        ...(person.judgeAffiliation !== undefined && {
          judge_affiliation: person.judgeAffiliation,
        }),
        // MYK9-570 / MYK9-664: written to `people_private` by `updateUser`.
        // Forwarded only when the caller set them: an absent value means "leave
        // what is stored", and a manager's form never holds the stored value.
        ...(person.dateOfBirth !== undefined && { date_of_birth: person.dateOfBirth || null }),
        ...(person.juniorHandlerNumbers !== undefined && {
          junior_handler_numbers: person.juniorHandlerNumbers,
        }),
      });
      if (error || !data) {
        // Keep the code alongside the message — the friendly-error helpers key
        // on it, and a refusal that arrives without one reads as a generic
        // failure (MYK9-136).
        throw Object.assign(new Error(error?.message || 'Failed to update user'), {
          code: error?.code,
        });
      }
      return mapDatabaseToUser(data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.users.all });
      // MYK9-3676: the entry flow asks for an address this record may now have.
      queryClient.invalidateQueries({ queryKey: ['exhibitorProfile'] });
      // MYK9-1010: the dog roster carries each owner's address, which gates
      // AKC classes in the entry wizard.
      queryClient.invalidateQueries({ queryKey: queryKeys.dogs });
      // MYK9-2292: the premium checklist reads each judge's affiliation from the person.
      queryClient.invalidateQueries({ queryKey: [PREMIUM_JUDGE_AFFILIATIONS_KEY] });
    },
  });
}
