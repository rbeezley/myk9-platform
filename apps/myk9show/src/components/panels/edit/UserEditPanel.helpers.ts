import { z } from 'zod';
import type { User as UserType, UserRole, JudgeQualification } from '@/types/user-types';
import { logger } from '@/services/LoggingService';
import type { UserFormData } from './UserEditPanel.types';
import { juniorHandlerNumbersPatch } from '@/features/registries/juniorHandlerPolicy';

/**
 * MYK9-570. A date of birth is optional, but a present one must be a real past
 * calendar date: the migration's CHECK refuses anything before 1900, and a date
 * in the future would make every junior derivation negative. Validated here so
 * the secretary sees a sentence rather than a Postgres constraint error.
 */
const dateOfBirthSchema = z.string().refine(value => {
  if (!value) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return false;
  const year = Number(value.slice(0, 4));
  if (year < 1900) return false;
  return parsed.getTime() <= Date.now();
}, 'Please enter a date of birth in the past');

// Zod schema for judge qualification entries
const judgeQualificationSchema = z.object({
  organization: z.enum(['AKC', 'UKC', 'FCI', 'NACSW', 'CPE', 'OTHER', 'Other']),
  level: z.string(),
  disciplines: z.array(z.string()),
  dateObtained: z.union([z.date(), z.null()]),
  expirationDate: z.union([z.date(), z.null()]),
  judgeNumber: z.string().min(1, 'Judge number is required'),
  showTypes: z.array(z.string()),
  certificationDate: z.string().min(1, 'Certification date is required'),
  status: z.enum(['Active', 'Suspended', 'Expired']),
});

// The fields shared by Add and Edit Person.
const userFormObject = z.object({
  firstName: z
    .string()
    .min(1, 'Please enter a first name')
    .refine(v => v.trim().length > 0, 'Please enter a first name'),
  lastName: z
    .string()
    .min(1, 'Please enter a last name')
    .refine(v => v.trim().length > 0, 'Please enter a last name'),
  // Optional (MYK9-931): a mail-in entrant has no email. One Person form.
  email: z
    .string()
    .refine(
      v => !v.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()),
      'Please enter a valid email address'
    ),
  phone: z
    .string()
    .refine(v => !v || /^[\d\s\-().+]+$/.test(v.trim()), 'Please enter a valid phone number'),
  address: z.string(),
  city: z.string(),
  state: z.string(),
  zipCode: z.string(),
  dateOfBirth: dateOfBirthSchema,
  juniorHandlerNumbers: z.record(z.string(), z.string()),
  judgeAffiliation: z.string().max(200, 'Keep the affiliation under 200 characters'),
  profileImage: z.string().optional(),
  pendingPhoto: z.custom<UserFormData['pendingPhoto']>().optional(),
  judgeQualifications: z.array(judgeQualificationSchema),
  roles: z.array(z.string()),
  bio: z.string().optional(),
  website: z.string().optional(),
  emergencyContact: z.string().optional(),
  emergencyPhone: z.string().optional(),
});

const ADDRESS_PARTS = ['address', 'city', 'state', 'zipCode'] as const;

/**
 * Edit: a partly filled address must at least name a city and state. An address left as the panel
 * opened it is not checked (MYK9-3507): people added with only a ZIP or a street exist, and a
 * name change must not require inventing the rest.
 */
export const userEditFormSchema = (baseline?: UserFormData): z.ZodSchema<UserFormData> =>
  userFormObject.superRefine((data, ctx) => {
    if (baseline && ADDRESS_PARTS.every(part => data[part] === baseline[part])) return;

    const hasAddressInfo =
      data.address?.trim() || data.city?.trim() || data.state?.trim() || data.zipCode?.trim();

    if (hasAddressInfo) {
      if (!data.city?.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Please enter a city when providing address information',
          path: ['city'],
        });
      }
      if (!data.state?.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Please enter a state when providing address information',
          path: ['state'],
        });
      }
    }
  }) as z.ZodSchema<UserFormData>;

// Zod schema for UserFormData
export const userFormSchema = userEditFormSchema();

/**
 * Add Person (MYK9-931): every address part is optional and independent. A mail-in
 * paper entry may carry only a ZIP or only a street, and the create paths store
 * each part on its own, so asking for city and state would force invented data.
 */
export const userCreateFormSchema = userFormObject as unknown as z.ZodSchema<UserFormData>;

// Convert UserType to form data
export const userToFormData = (user: Partial<UserType>): UserFormData => {
  // Handle both camelCase and snake_case field names for compatibility
  const userRecord = user as Record<string, unknown>;

  const result = {
    firstName: user.firstName || (userRecord.first_name as string) || '',
    lastName: user.lastName || (userRecord.last_name as string) || '',
    email: user.email || '',
    phone: user.phone || '',
    address: user.address || (userRecord.street_address as string) || '',
    city: user.city || '',
    state: user.state || '',
    zipCode: user.zipCode || (userRecord.zip_code as string) || '',
    // MYK9-664: write-only. Never seeded from the person, even when the caller
    // could read the value: the stored date of birth does not reach this panel.
    dateOfBirth: '',
    juniorHandlerNumbers: {},
    judgeAffiliation: user.judgeAffiliation || '',
    profileImage: user.profileImage || (userRecord.profile_image_url as string) || '',
    judgeQualifications: (user.judgeQualifications as JudgeQualification[]) || [],
    roles: (user.roles || []) as unknown as string[], // Handle UserRole[] type
    bio: (userRecord.bio as string) || '', // Extended field
    website: (userRecord.website as string) || '', // Extended field
    emergencyContact: (userRecord.emergencyContact as string) || '', // Extended field
    emergencyPhone: (userRecord.emergencyPhone as string) || '', // Extended field
  };

  logger.debug('UserEditPanel userToFormData debug:', 'panels', {
    data: {
      originalUser: user,
      userRecord: userRecord,
      resultingFormData: result,
      addressSources: {
        'user.address': user.address,
        'userRecord.street_address': userRecord.street_address,
      },
    },
  });

  return result;
};

/**
 * The junior handler half of a save (MYK9-570 / MYK9-664).
 *
 * The panel is write-only for these fields, so a blank input means "leave what
 * is stored", never "clear it": a manager who cannot see a handler's date of
 * birth must not be able to wipe it by saving an unrelated phone number. Only
 * what was typed is emitted, and the numbers go as a merge patch.
 */
function juniorHandlerFieldsToSave(
  formData: UserFormData
): Pick<Partial<UserType>, 'dateOfBirth' | 'juniorHandlerNumbers'> {
  const numbers = juniorHandlerNumbersPatch(formData.juniorHandlerNumbers, { clearBlanks: false });
  return {
    ...(formData.dateOfBirth ? { dateOfBirth: formData.dateOfBirth } : {}),
    ...(numbers ? { juniorHandlerNumbers: numbers } : {}),
  };
}

/**
 * Whether the Judge section (the affiliation) applies to this person: a judge role, or a judge
 * qualification (the show wizard's new judge has only the qualification). One rule for showing
 * the field and for saving it (MYK9-2292).
 */
export const isJudgePerson = (person: {
  roles?: readonly unknown[] | undefined;
  judgeQualifications?: readonly unknown[] | undefined;
}): boolean =>
  (person.roles ?? []).includes('judge') || (person.judgeQualifications ?? []).length > 0;

/**
 * MYK9-2292: a judge's affiliation goes out only when the field differs from the value the panel
 * opened with. A surface that never loaded the stored affiliation (the admin roster) opens with
 * '' and must not clear it by saving an unrelated phone number; a cleared box still clears it.
 */
function judgeAffiliationToSave(
  formData: UserFormData,
  initialData: UserFormData | undefined
): Pick<Partial<UserType>, 'judgeAffiliation'> {
  if (!isJudgePerson(formData)) return {};
  const next = formData.judgeAffiliation.trim();
  return next === (initialData?.judgeAffiliation ?? '').trim() ? {} : { judgeAffiliation: next };
}

/**
 * MYK9-3507: an address part goes out only when it differs from the value the panel opened with.
 * A surface that never loaded the stored address opens with '' and must not clear it by saving a
 * name; a box cleared on purpose still differs. With no baseline (Add Person) every part is sent.
 */
function addressToSave(
  formData: UserFormData,
  initialData: UserFormData | undefined
): Pick<Partial<UserType>, 'address' | 'city' | 'state' | 'zipCode'> {
  return Object.fromEntries(
    ADDRESS_PARTS.filter(part => !initialData || formData[part] !== initialData[part]).map(part => [
      part,
      formData[part],
    ])
  );
}

// Convert form data back to UserType
export const formDataToUser = (
  formData: UserFormData,
  initialData?: UserFormData
): Partial<UserType> => ({
  firstName: formData.firstName,
  lastName: formData.lastName,
  email: formData.email,
  phone: formData.phone,
  ...addressToSave(formData, initialData),
  // MYK9-570 / MYK9-664: emitted only when somebody typed one (write-only).
  ...juniorHandlerFieldsToSave(formData),
  ...judgeAffiliationToSave(formData, initialData),
  profileImage: formData.profileImage,
  judgeQualifications: formData.judgeQualifications,
  roles: formData.roles as UserRole[],
  ...(formData.bio && ({ bio: formData.bio } as Record<string, unknown>)),
  ...(formData.website && ({ website: formData.website } as Record<string, unknown>)),
  ...(formData.emergencyContact &&
    ({ emergencyContact: formData.emergencyContact } as Record<string, unknown>)),
  ...(formData.emergencyPhone &&
    ({ emergencyPhone: formData.emergencyPhone } as Record<string, unknown>)),
});
