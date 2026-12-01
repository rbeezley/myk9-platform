import { z } from 'zod';
import { REGISTRATION_STATUS_VALUES, type Registration } from '@/types/dog-types';
import { parseLocalDateString } from '@/utils/dateLocal';
import type { DogFormData } from './types';

const MAX_IMAGE_URL_LENGTH = 7 * 1024 * 1024; // ~5 MB of image data as base64 (JS string length, not bytes)

/**
 * Strict DOB parser. Only accepts ISO `YYYY-MM-DD` (what `<input type="date">`
 * produces) and rejects inputs that silently roll over like Feb 30 → March 1.
 * Other formats (`MM/DD/YYYY`, natural-language) are rejected outright so the
 * UI can't drift away from the canonical ISO form.
 */
const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const parseStrictDob = (val: string): Date | null => {
  const match = ISO_DATE_PATTERN.exec(val);
  if (!match) return null;
  const d = parseLocalDateString(val);
  if (!d) return null;
  const day = Number(match[3]);
  return d.getDate() === day ? d : null;
};

const REG_NUMBER_PATTERN = /^[A-Za-z0-9\-/]+$/;

const isValidString = (v: unknown, max: number): v is string =>
  typeof v === 'string' && v.length <= max;

const isValidOptionalString = (v: unknown, max: number): boolean =>
  v === undefined || (typeof v === 'string' && v.length <= max);

const isRegistration = (v: unknown): v is Registration => {
  if (!v || typeof v !== 'object') return false;
  const r = v as Record<string, unknown>;
  return (
    isValidString(r.id, 64) &&
    isValidString(r.organization, 120) &&
    r.organization.length > 0 &&
    isValidString(r.registeredName, 200) &&
    r.registeredName.length > 0 &&
    isValidString(r.breed, 120) &&
    r.breed.length > 0 &&
    isValidOptionalString(r.variety, 120) &&
    isValidString(r.registrationNumber, 64) &&
    r.registrationNumber.length > 0 &&
    REG_NUMBER_PATTERN.test(r.registrationNumber) &&
    typeof r.status === 'string' &&
    (REGISTRATION_STATUS_VALUES as readonly string[]).includes(r.status) &&
    isValidOptionalString(r.applicationNumber, 64) &&
    isValidOptionalString(r.submissionDate, 40) &&
    isValidOptionalString(r.registrationDate, 40) &&
    isValidOptionalString(r.certificate, 500)
  );
};

/** What is wrong with one registration, as a phrase after "Registration N", or null. */
function registrationProblem(value: unknown): string | null {
  if (isRegistration(value)) return null;
  const r = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const blank = (v: unknown) => typeof v !== 'string' || v.trim().length === 0;
  if (blank(r.organization)) return 'needs an organization';
  if (blank(r.registeredName)) return 'needs a registered name';
  if (blank(r.breed)) return 'needs a breed';
  if (blank(r.registrationNumber)) return 'needs a registration number';
  if (!REG_NUMBER_PATTERN.test(r.registrationNumber as string)) {
    return 'has an invalid registration number (letters, numbers, - and / only)';
  }
  if (!(REGISTRATION_STATUS_VALUES as readonly string[]).includes(r.status as string)) {
    return 'needs a valid status';
  }
  return 'has a value that is too long or invalid';
}

const registrationsSchema = z
  .custom<Registration[]>(val => Array.isArray(val), { message: 'Invalid registrations' })
  .superRefine((registrations, ctx) => {
    // Name the row and the field, so the user is not left hunting (MYK9-931).
    registrations.forEach((registration, index) => {
      const problem = registrationProblem(registration);
      if (problem) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Registration ${index + 1} ${problem}`,
        });
      }
    });
  });

/**
 * Zod schema for AddDogPanel form data.
 * Replaces the legacy validateDogData function.
 */
export const addDogSchema = z.object({
  // MYK9-90 §5.1 — `.trim()` BEFORE `.min(1)`, deliberately. A bare `min(1)`
  // accepts "   ", and the call name is now a NOT NULL database column, so a
  // whitespace-only value was normalised to empty further downstream — after
  // the dog had already been written to IndexedDB and queued for sync. This is
  // the earliest point in the write lifecycle, and it is the only one that runs
  // before anything is persisted on either the online or the offline-first
  // path. Trimming here also means every consumer receives a normalised value.
  callName: z.string().trim().min(1, 'Please enter a call name').max(120, 'Call name is too long'),
  gender: z
    .enum(['Male', 'Female', ''] as const, { message: 'Please select a sex' })
    .refine(v => v !== '', 'Please select a sex'),
  dateOfBirth: z
    .string()
    // MYK9-2648: optional. A missing one is a checklist warning on the entry, never a refusal.
    .superRefine((val, ctx) => {
      if (!val) return;
      const d = parseStrictDob(val);
      if (!d) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Please enter a valid date' });
        return;
      }
      if (d > new Date()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Date of birth cannot be in the future',
        });
        return;
      }
      const earliestAllowed = new Date(new Date().getFullYear() - 30, 0, 1);
      if (d < earliestAllowed) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Date of birth seems too far in the past',
        });
      }
    }),
  ownerId: z.string().min(1, 'Please select an owner').max(64),
  // Color & Markings lives on the Optional details tab (AdditionalInfoTab), not
  // Essentials — stays optional (no `.min`) so the Essentials step can complete
  // without it.
  color: z.string().max(60, 'Color is too long'),
  height: z.string().max(20, 'Height is too long'),
  weight: z.string().max(20, 'Weight is too long'),
  microchip: z
    .string()
    .max(30)
    .refine(
      val => !val || /^[A-Za-z0-9]{9,20}$/.test(val),
      'Microchip must be 9-20 alphanumeric characters'
    ),
  spayedNeutered: z.boolean(),
  imageUrl: z
    .string()
    .max(MAX_IMAGE_URL_LENGTH, 'Photo is too large')
    .refine(
      val => !val || val.startsWith('data:image/') || /^https?:\/\//i.test(val),
      'Photo must be an image'
    ),
  registrations: registrationsSchema,
});

/** What an exhibitor sees when they try to move past Registration with none. */
export const REGISTRATION_REQUIRED_MESSAGE = "Enter your dog's registration number to continue";

/**
 * Add Dog's schema for a user who may NOT add a dog without a registration
 * (MYK9-1162): `addDogSchema` plus one issue on `registrations` when there is
 * none, which `locateInvalidField` already pins to the Registration step, so the
 * step gate and the Save check enforce it with no bespoke code. Show managers
 * use `addDogSchema`, where a registration stays optional.
 */
export const addDogSchemaRequiringRegistration = addDogSchema.extend({
  registrations: registrationsSchema.superRefine((registrations, ctx) => {
    if (registrations.length === 0) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: REGISTRATION_REQUIRED_MESSAGE });
    }
  }),
});

/**
 * Check whether a specific tab's required fields have been filled in.
 * Works with the form's data directly — does NOT re-run Zod validation.
 */
export const isTabValid = (tab: string, formData: DogFormData): boolean => {
  switch (tab) {
    case 'basic':
      return !!(
        formData.callName?.trim() &&
        formData.gender &&
        formData.ownerId
      );
    case 'registration':
      if (formData.registrations.length === 0) return true;
      return formData.registrations.every(
        reg =>
          reg.organization?.trim() &&
          reg.registeredName?.trim() &&
          reg.breed?.trim() &&
          reg.registrationNumber?.trim()
      );
    case 'optional':
      return true;
    default:
      return true;
  }
};

/**
 * Calculate a human-readable age string from a date-of-birth string.
 * Handles invalid dates, future dates, timezone drift, and day-of-month rollovers.
 */
export const calculateAge = (dateOfBirth: string): string => {
  if (!dateOfBirth) return '';

  const birth = parseStrictDob(dateOfBirth);
  if (!birth) return '';

  const now = new Date();
  if (birth > now) return '';

  let years = now.getFullYear() - birth.getFullYear();
  let months = now.getMonth() - birth.getMonth();

  if (now.getDate() < birth.getDate()) {
    months -= 1;
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }

  if (years < 0) return '';

  if (years === 0) {
    return `${months} ${months === 1 ? 'month' : 'months'}`;
  }
  if (months === 0) {
    return `${years} ${years === 1 ? 'year' : 'years'}`;
  }
  return `${years} ${years === 1 ? 'year' : 'years'}, ${months} ${months === 1 ? 'month' : 'months'}`;
};
