import type { PendingPhoto } from '../formPhoto';
import type { MutableRefObject } from 'react';
import type { Dog as DogType, Registration } from '@/types/dog-types';
import { UserRole } from '@/types/auth-types';
import type { EditPanelVariant } from '../EditPanelWrapper';

export interface AddDogPanelProps {
  open: boolean;
  onClose: () => void;
  /** `existing` is true when a duplicate match was chosen instead of creating a dog. */
  onDogCreated: (dog: DogType, options?: { existing?: boolean }) => void;
  userRole?: UserRole | undefined;
  currentUserPersonId?: string | undefined;
  variant?: EditPanelVariant;
  offlineFirst?: boolean | undefined;
  offlineDependsOn?: string[] | undefined;
  /**
   * When provided, the "Dog saved" confirmation toast gains an "Enter a show"
   * next-action that calls this with the new dog (4.E). Opt-in per caller so it
   * only appears where entering a show is the natural next step (the standalone
   * Dogs page) — not mid-registration, where the dog is already being entered.
   */
  onEnterShowWithDog?: ((dog: DogType) => void) | undefined;
  /**
   * `YYYY-MM-DD` start of the show being entered, when the caller is mid-
   * registration. The date-of-birth warning judges "old enough" on that day
   * instead of today (MYK9-1060).
   */
  showStartDate?: string | undefined;
  /**
   * The show whose add-entry flow opened the panel. Recorded on the new dog as
   * `created_from_show_id` so an admin diagnostic can find dogs added and never
   * entered (MYK9-1059). Left unset everywhere else.
   */
  createdFromShowId?: string | undefined;
  /**
   * The show's registry id (AKC/UKC/ASCA) when entering a show. A new
   * registration's organization starts there instead of on AKC (MYK9-832).
   */
  defaultRegistryId?: string | null | undefined;
  /**
   * The owner to start with when the panel opens from a form that already has one in play (the
   * entry form's selected dogs, MYK9-2647). A suggestion only: the secretary can change it, and
   * a contextual `currentUserPersonId` wins over it.
   */
  defaultOwnerId?: string | undefined;
  /**
   * `inline` only (MYK9-1081): filled with this form's close request. While the
   * registration sub-mode shows it leaves the sub-mode; otherwise it is the
   * dog form's own Cancel (discard prompt when dirty).
   */
  closeRequestRef?: MutableRefObject<(() => void) | null> | undefined;
  /**
   * Keeps the dog photo control, which the inline form drops because its photo
   * dialog would stack on the host panel (MYK9-1081, D4). Set by Add Dog's own
   * slide-out host (MYK9-1116), where the photo dialog is the only overlay.
   */
  showPhoto?: boolean | undefined;
  /** `inline` only: which view of Add Dog is showing, so the host can title it. */
  onSubModeChange?: ((mode: AddDogSubMode) => void) | undefined;
}

/** Add Dog's views when inline: the dog form, or its registration form in place of it. */
export type AddDogSubMode = 'dog' | 'registration-add' | 'registration-edit';

export interface DogFormData extends Record<string, unknown> {
  // Basic Information
  callName: string;
  gender: 'Male' | 'Female' | '';
  dateOfBirth: string;
  color: string;

  // Optional Information
  height: string;
  weight: string;
  microchip: string;
  spayedNeutered: boolean;
  pendingPhoto: PendingPhoto | null;

  // Owner Information
  ownerId: string;

  // Registration Information
  registrations: Registration[];
  /** MYK9-3694: typed only for a dog added with no registration. */
  unregisteredBreed: string;
}

/**
 * Factory for a fresh initial form-data object. A factory (not a shared const)
 * prevents accidental cross-instance mutation of the `registrations` array.
 */
export const createInitialFormData = (): DogFormData => ({
  callName: '',
  gender: '',
  dateOfBirth: '',
  color: '',
  height: '',
  weight: '',
  microchip: '',
  spayedNeutered: false,
  pendingPhoto: null,
  ownerId: '',
  registrations: [],
  unregisteredBreed: '',
});

export type TabValue = 'basic' | 'registration' | 'optional';
