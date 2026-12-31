// Re-export User type for components that import from dog-types
export type { User, UserRole, JudgeQualification } from './user-types';
import {
  resolveDogIdentity,
  type DogRegistrationLike,
  type MappedDogRegistrationLike,
} from '@/features/dogs/identity';

export type DogStatus = 'active' | 'retired' | 'deceased';

/**
 * Registration statuses accepted by the Zod schema and UI.
 * Shared between `registrationFormSchema` and `AddDogPanel/validation`
 * so the form, validator, and type stay in lockstep.
 */
export const REGISTRATION_STATUS_VALUES = ['Active', 'Pending', 'Expired', 'Under review'] as const;

export type RegistrationStatus = (typeof REGISTRATION_STATUS_VALUES)[number];

// Judge-specific information
export interface JudgeInfo {
  judgeNumber: string;
  qualifications: JudgeQualificationDetailed[];
  certifications: JudgeCertification[];
  availability: {
    startDate: Date | null;
    endDate: Date | null;
    blackoutDates: Date[];
    maxShowsPerMonth: number;
    travelRadius: number;
  };
  availabilityStatus?: 'available' | 'busy' | 'unavailable';
  [key: string]: unknown; // Index signature for JSON compatibility
}

export interface JudgeQualificationDetailed {
  organization: 'AKC' | 'UKC' | 'FCI' | 'Other';
  level: string;
  disciplines: string[];
  dateObtained: Date | null;
  expirationDate: Date | null;
}

export interface JudgeCertification {
  name: string;
  issuingBody: string;
  dateObtained: Date | null;
  expirationDate: Date | null;
  certificationNumber: string;
}

/**
 * Represents a dog's registration with a kennel club or organization.
 * Contains all official registration information and status.
 *
 * @example
 * ```typescript
 * const akcRegistration: Registration = {
 *   id: 'reg-123',
 *   organization: 'AKC',
 *   registeredName: 'Champion Goldenworth Max',
 *   breed: 'Golden Retriever',
 *   variety: 'Standard',
 *   registrationNumber: 'SS12345678',
 *   status: 'Active',
 *   registrationDate: '2023-01-15'
 * };
 * ```
 */
export interface Registration {
  id: string;
  organization: string;
  registeredName: string;
  breed: string;
  variety?: string;
  /**
   * Deterministic identity-resolution fields retained from `dog_registrations`.
   *
   * They must survive mapping: without them `resolveDogIdentity` cannot tell the
   * primary/earliest registration from the rest and silently falls back to
   * ordering by `id`, which picks a different registration — and therefore a
   * different breed — than every unmapped surface (MYK9-90 review round 2).
   * `entryBlankOptions` (#1480) feeds them back into the resolver so a prefilled
   * entry blank resolves the same registration as every other surface.
   */
  createdAt?: string | undefined;
  isPrimary?: boolean | undefined;
  registrationNumber: string;
  status: 'Active' | 'Expired' | 'Pending' | 'Under review' | string;
  applicationNumber?: string;
  submissionDate?: string;
  registrationDate?: string;
  certificate?: string;
}

/**
 * Represents a dog owner with contact information.
 * Used for associating dogs with their owners and communication.
 *
 * @example
 * ```typescript
 * const owner: Owner = {
 *   id: 'owner-456',
 *   name: 'John Smith',
 *   email: 'john.smith@email.com',
 *   phone: '+1-555-123-4567',
 *   profileImage: 'https://example.com/avatar.jpg'
 * };
 * ```
 */
export interface Owner {
  id: string;
  name: string;
  email?: string | undefined;
  phone?: string | undefined;
  profileImage?: string | undefined;
  /** MYK9-1010: the mailing address an AKC entry prints in the marked catalog. */
  streetAddress?: string | undefined;
  city?: string | undefined;
  state?: string | undefined;
  zipCode?: string | undefined;
}

/**
 * Core dog entity representing a dog in the show management system.
 * Contains all essential information including registration, health, and competition data.
 *
 * @example
 * ```typescript
 * const dog: Dog = {
 *   id: 'dog-789',
 *   name: 'Champion Goldenworth Max',
 *   callName: 'Max',
 *   breed: 'Golden Retriever',
 *   sex: 'male',
 *   dateOfBirth: '2020-03-15',
 *   ownerId: 'owner-456',
 *   ownerName: 'John Smith',
 *   registrations: [{
 *     id: 'reg-123',
 *     organization: 'AKC',
 *     registeredName: 'Champion Goldenworth Max',
 *     breed: 'Golden Retriever',
 *     registrationNumber: 'SS12345678',
 *     status: 'Active'
 *   }],
 *   height: '24 inches',
 *   weight: '70 lbs',
 *   color: 'Golden',
 *   microchipNumber: '123456789012345',
 *   healthRecords: {
 *     vaccinations: [...],
 *     vetVisits: [...]
 *   }
 * };
 * ```
 */
export interface Dog {
  id: string;
  name: string; // Official or registered name
  breed: string; // Required field
  /**
   * MYK9-3694: the breed typed for a dog that has no registration at all, kept in
   * `dogs.breed`. Set only for such a dog; a registered dog's breed is on its
   * registration (MYK9-90).
   */
  unregisteredBreed?: string | undefined;
  sex: 'male' | 'female'; // Required field
  age?: number | undefined; // Or consider dateOfBirth for more precision
  ownerId: string; // Owner ID
  /** Co-owner person id (`dogs.co_owner_id`). Carried through the offline replica too; devices that already synced pick it up on the 24h full sync. */
  coOwnerId?: string | undefined;
  ownerName?: string | undefined; // Owner name for easier display
  /** The owner could not be read offline and was never remembered on this device (MYK9-1189). */
  ownerUnavailableOffline?: boolean | undefined;
  owner?: Owner | undefined; // Owner object (can be populated later)
  description?: string | undefined;
  // Fields from LegacyDog
  callName?: string | undefined; // Added from LegacyDog
  height?: string | undefined;
  weight?: string | undefined;
  gender?: 'Male' | 'Female' | '' | undefined; // Added from LegacyDog, made optional for flexibility
  dateOfBirth?: string | undefined;
  birthDate?: string | undefined; // Alternative naming
  imageUrl?: string | undefined;
  registrations?: Registration[] | undefined; // Added from LegacyDog, made optional
  /** False when the registration read was incomplete; [] is then not authoritative. */
  registrationsReadComplete?: boolean | undefined;
  color?: string | undefined;
  microchip?: string | undefined;
  spayedNeutered?: boolean | undefined;
  microchipNumber?: string | undefined; // Alternative naming
  alertBehavior?: string | undefined; // MYK9-3828: how the dog alerts
  deletedAt?: string | undefined;
  deletedBy?: string | undefined;

  // Lifecycle status
  status?: DogStatus | undefined;
  deceasedDate?: string | undefined;

  // Health records
  healthRecords?:
    | {
        vaccinations?:
          | Array<{
              id: string;
              name: string;
              date: string;
              nextDue?: string | undefined;
              veterinarian: string;
            }>
          | undefined;
        medications?:
          | Array<{
              id: string;
              name: string;
              dosage: string;
              frequency: string;
              startDate: string;
              endDate?: string | undefined;
            }>
          | undefined;
        allergies?:
          | Array<{
              id: string;
              allergen: string;
              severity: string;
              reaction: string;
              notes?: string | undefined;
            }>
          | undefined;
      }
    | undefined;

  // Competition data
  currentLevel?: string | undefined;
  measurements?:
    | {
        height?: number | undefined;
        weight?: number | undefined;
        measuredAt?: string | undefined;
        measuredBy?: string | undefined;
      }
    | undefined;

  // Sync metadata for Local-First architecture
  _version?: number | undefined;
  _lastModified?: Date | undefined;
  _lastModifiedBy?: string | undefined;
  _syncStatus?: 'synced' | 'pending' | 'error' | 'conflict' | undefined;
  _localOnly?: boolean | undefined;
}

// User interface now imported from user-types.ts

// Input types for creating/updating
export interface DogInput {
  name: string;
  callName?: string | undefined; // Optional call name (nickname)
  breed: string;
  sex: 'male' | 'female';
  birthDate?: string | undefined;
  color?: string | undefined;
  weight?: number | null | undefined;
  height?: number | null | undefined;
  ownerId: string;
  ownerName?: string | undefined;
  alertBehavior?: string | undefined;
  microchipNumber?: string | undefined;
  imageUrl?: string | undefined;
  spayedNeutered?: boolean | undefined;
  status?: DogStatus | undefined;
  deceasedDate?: string | undefined;
  registrations?:
    | Array<{
        organization: string;
        number: string;
        registrationDate?: string | undefined;
        type: string;
        status: string;
      }>
    | undefined;
  healthRecords?:
    | {
        vaccinations?:
          | Array<{
              id: string;
              name: string;
              date: string;
              nextDue?: string | undefined;
              veterinarian: string;
            }>
          | undefined;
        medications?:
          | Array<{
              id: string;
              name: string;
              dosage: string;
              frequency: string;
              startDate: string;
              endDate?: string | undefined;
            }>
          | undefined;
        allergies?:
          | Array<{
              id: string;
              allergen: string;
              severity: string;
              reaction: string;
              notes?: string | undefined;
            }>
          | undefined;
      }
    | undefined;
}

/**
 * Get the display name for a dog (call name preferred, falls back to registered name).
 */
export function getDogDisplayName(dog: Pick<Dog, 'callName' | 'name'>): string {
  return dog.callName || dog.name;
}

/**
 * Consistent placeholder for a dog whose breed is genuinely not recorded.
 * Use everywhere instead of the ad-hoc mix ("Unknown", "—", "No breed
 * specified", "Mixed Breed"-as-a-default) the exhibitor UX audit flagged.
 */
export const BREED_NOT_SET = 'Breed not set';

export function isMeaningfulBreed(breed: string | null | undefined): breed is string {
  if (!breed) return false;
  const trimmed = breed.trim();
  // '' and a stored legacy "Unknown" are placeholders, not real breeds.
  // 'Mixed Breed' IS a real, selectable breed and is preserved.
  return trimmed.length > 0 && trimmed.toLowerCase() !== 'unknown';
}

/**
 * Resolve a dog's breed for DISPLAY on a generic (not organization-scoped)
 * surface.
 *
 * MYK9-90: breed belongs to a registration with a sanctioning organization, not
 * to the dog, so a registered dog's breed is read from its PRIMARY registration.
 * A dog with no registration shows the breed someone typed for it
 * (`unregisteredBreed`, MYK9-3694), and without one `BREED_NOT_SET`. Nothing here
 * may reach paperwork: organization-scoped surfaces (entry blanks, AKC/UKC
 * submissions) resolve through `resolveDogIdentityForOrganization` instead, which
 * returns a blank rather than borrowing another organization's breed.
 *
 * `breed` is accepted in the parameter type but ignored, so callers passing a
 * whole `Dog` keep compiling.
 */
export function getDogBreedLabel(dog: {
  breed?: string | null | undefined;
  unregisteredBreed?: string | undefined;
  registrations?: readonly (DogRegistrationLike | MappedDogRegistrationLike)[] | null | undefined;
}): string {
  // MYK9-3694: a dog with no registration shows the breed typed for it.
  const breed = dog.registrations?.length
    ? resolveDogIdentity(dog.registrations).breed
    : dog.unregisteredBreed;
  return isMeaningfulBreed(breed) ? breed : BREED_NOT_SET;
}

/** Resolve a generic-surface registered name without borrowing from `Dog.name`. */
export function getDogRegisteredName(dog: {
  registrations?: readonly (DogRegistrationLike | MappedDogRegistrationLike)[] | null | undefined;
}): string | null {
  const registeredName = resolveDogIdentity(dog.registrations).registeredName;
  return registeredName && registeredName.trim() ? registeredName.trim() : null;
}

/**
 * The registered name to show ALONGSIDE the call name, or `null` when it would
 * only repeat it.
 *
 * Call sites render `CALLNAME "Registered Name"`. A dog whose registered name
 * IS its call name then reads `MAPLE "MAPLE"` (MYK9-485). Compared after
 * trimming and case-folding, because the two values are typed on different
 * screens and differ in case far more often than in substance.
 */
export function getDogDistinctRegisteredName(
  dog: Pick<Dog, 'callName' | 'name'> & {
    registrations?: readonly (DogRegistrationLike | MappedDogRegistrationLike)[] | null | undefined;
  }
): string | null {
  const registeredName = getDogRegisteredName(dog);
  if (!registeredName) return null;
  const displayName = getDogDisplayName(dog).trim().toLowerCase();
  return registeredName.toLowerCase() === displayName ? null : registeredName;
}

/**
 * Format a dog's age for display, or `null` when its date of birth is not
 * recorded (or is not a usable date). `null` means "we do not know" — render
 * nothing rather than a zero, which would read as a fact.
 *
 * Counts whole calendar months rather than dividing by 365.25: a puppy is the
 * case where the difference shows, and "0 yrs old" is the wrong answer for one.
 * `now` is injectable so callers and tests can pin the reference instant.
 */
export function formatDogAge(
  dog: { dateOfBirth?: string | null | undefined; birthDate?: string | null | undefined },
  now: Date = new Date()
): string | null {
  const raw = dog.dateOfBirth || dog.birthDate;
  if (!raw) return null;

  // Parsed field-by-field: `new Date('2020-01-01')` is UTC midnight, which can
  // land on the previous local day and shift a birthday by one.
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw.trim());
  const born = match
    ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    : new Date(raw);
  if (Number.isNaN(born.getTime())) return null;

  let months = (now.getFullYear() - born.getFullYear()) * 12 + (now.getMonth() - born.getMonth());
  if (now.getDate() < born.getDate()) months -= 1;
  // A date of birth in the future is data entry, not a newborn.
  if (months < 0) return null;

  const years = Math.floor(months / 12);
  if (years >= 1) return years === 1 ? '1 yr old' : `${years} yrs old`;
  if (months >= 1) return months === 1 ? '1 mo old' : `${months} mos old`;
  return 'Under 1 mo old';
}

export interface PersonInput {
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  streetAddress?: string;
  city?: string;
  state?: string;
  zipCode?: string;
  profileImage?: string;
  associatedDogs?: string[];
  dogs?: Dog[];
}
