import type { User as UserType } from '@/types/user-types';
import type { UserFormData } from './userDetailsTypes';

/**
 * The person-update payload the secretary's edit panel sends, lifted out of
 * `UserDetailsView` (MYK9-570) so that file stops growing past the 500-line
 * limit and so the payload can be tested without rendering the page.
 *
 * It is hand-listed rather than a spread, deliberately: `Partial<User>` carries
 * derived and display-only fields (`name`, `dogs`, `roles`, sync metadata) that
 * must never reach a `people` UPDATE. The cost of that choice is that a NEW
 * column is silently dropped until it is named here — which is exactly what
 * happened to the junior handler fields in round 1 of this issue's review, and
 * why `userEditSavePayload.test.ts` pins the list.
 */
export function buildUserEditSavePayload(userData: Partial<UserType>): Partial<UserType> {
  const addressValue = userData.address ?? userData.streetAddress;
  return {
    ...(userData.firstName !== undefined && { firstName: userData.firstName }),
    ...(userData.lastName !== undefined && { lastName: userData.lastName }),
    ...(userData.email !== undefined && { email: userData.email }),
    ...(userData.phone !== undefined && { phone: userData.phone }),
    // Roles are managed via the user_roles table (RoleManager), not on people.
    // MYK9-3507: an absent address part means "unchanged", so it is never filled in as ''.
    ...(addressValue !== undefined && { address: addressValue }),
    ...(userData.city !== undefined && { city: userData.city }),
    ...(userData.state !== undefined && { state: userData.state }),
    ...(userData.zipCode !== undefined && { zipCode: userData.zipCode }),
    // MYK9-2292: forwarded only when the panel produced it (the judge field), so a save from a
    // surface without it never clears a stored affiliation.
    ...(userData.judgeAffiliation !== undefined && { judgeAffiliation: userData.judgeAffiliation }),
    // MYK9-570: the junior handler inputs. Both are optional on the form, so
    // both are forwarded only when the panel actually produced them.
    ...(userData.dateOfBirth !== undefined && { dateOfBirth: userData.dateOfBirth }),
    ...(userData.juniorHandlerNumbers !== undefined && {
      juniorHandlerNumbers: userData.juniorHandlerNumbers,
    }),
    // MYK9-3519: present only when the panel uploaded or changed the photo.
    ...(userData.profileImage !== undefined && { profileImage: userData.profileImage }),
  };
}

/**
 * The page's displayed values after a SUCCESSFUL save. Applied only once the
 * update resolves, so a refused save leaves the stored values on screen.
 */
export function buildSavedFormDataUpdates(userData: Partial<UserType>): Partial<UserFormData> {
  const addressValue = userData.address ?? userData.streetAddress;
  return {
    ...(userData.firstName !== undefined && {
      name: `${userData.firstName} ${userData.lastName || ''}`.trim(),
    }),
    ...(userData.email !== undefined && { email: userData.email }),
    ...(userData.phone !== undefined && { phone: userData.phone }),
    ...(addressValue !== undefined && { address: addressValue }),
    ...(userData.city !== undefined && { city: userData.city }),
    ...(userData.state !== undefined && { state: userData.state }),
    ...(userData.zipCode !== undefined && { zipCode: userData.zipCode }),
    ...(userData.profileImage !== undefined && { photo: userData.profileImage }),
  };
}
