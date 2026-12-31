/**
 * Types for the AKC Scent Work entry form generation.
 * These represent the joined data needed to populate one entry form per dog.
 */

/** Secretary info for the form header "Entries should be sent to" block */
export interface EntryFormSecretary {
  name: string;
  streetAddress: string | null;
  city: string | null;
  state: string | null;
  zipCode: string | null;
}

/** A trial row in the class selection grid */
export interface EntryFormTrial {
  id: string;
  date: string;
  /** trials.name — the display label (MYK9-704). */
  name?: string;
  /**
   * MYK9-282: `trials.trial_number` is a TEXT column holding labels like
   * "Friday Trial 1". This was typed `number` and populated with
   * `Number(trial_number)`, which is NaN for every non-numeric label — the
   * official AKC entry form printed "Trial NaN". Typecheck could not catch it:
   * NaN satisfies `number`. Every other trialNumber type in the codebase is a
   * string; this one was the outlier.
   */
  trialNumber: string;
}

/** A class offered at the show (used to build the grid columns) */
export interface EntryFormClass {
  id: string;
  trialId: string;
  element: string;
  level: string;
  /** `classes.section` ("A" / "B"), normalized through `resolveClassSection`. */
  section?: string | null;
}

/** A single entry for a dog in one class */
export interface EntryFormEntry {
  id: string;
  trialId: string;
  classId: string;
  element: string;
  level: string;
  /** `classes.section` ("A" / "B"), normalized through `resolveClassSection`. */
  section?: string | null;
  armband: number | null;
  handler: string | null;
  /** MYK9-570: `entries.handler_id` — the person behind the printed handler name. */
  handlerId: string | null;
  submittedAt: string | null;
  /**
   * MYK9-845: raw `entries.entry_status`, needed to skip withdrawn / scratched /
   * not-accepted entries and the superseded half of a move-up (`'moved'`) when
   * marking which classes a dog is entered in. Optional so existing fixtures
   * that predate this field keep compiling.
   */
  entryStatus?: string | null;
  /** MYK9-2721: `entries.check_in_status`; a `pulled` entry is not entered any more. */
  checkInStatus?: string | null;
}

/** Dog registration info from dog_registrations table */
export interface EntryFormRegistration {
  registeredName: string | null;
  registrationNumber: string;
  organization: string;
  variety: string | null;
}

/** Owner/person info */
export interface EntryFormPerson {
  firstName: string | null;
  lastName: string | null;
  streetAddress: string | null;
  city: string | null;
  state: string | null;
  zipCode: string | null;
  phone: string | null;
  email: string | null;
}

/** One dog's complete data for a single entry form page */
export interface EntryFormDog {
  /** MYK9-3828: how the dog alerts; printed on the UKC form's Master/Elite line. */
  alertBehavior?: string | null;
  dogId: string;
  callName: string;
  breed: string;
  sex: string | null;
  dateOfBirth: string | null;
  registration: EntryFormRegistration | null;
  breeder: string | null;
  sire: string | null;
  dam: string | null;
  owner: EntryFormPerson;
  handler: string | null;
  /**
   * MYK9-570: the handler's date of birth (`people.date_of_birth`, ISO
   * `YYYY-MM-DD`) and registry-issued junior handler numbers, carried RAW so the
   * form builder can derive junior status against the trial date and registry
   * the form is actually for. Null/undefined when the entry has no `handler_id`
   * or the person has no date of birth.
   */
  handlerDateOfBirth: string | null;
  handlerJuniorHandlerNumbers: Record<string, string> | undefined;
  armband: number | null;
  entries: EntryFormEntry[];
  agreementDate: string | null;
}

/** The AKC Scent Work element columns in the class grid */
export const AKC_SCENT_WORK_ELEMENTS = [
  'Container',
  'Interior',
  'Exterior',
  'Buried',
  'Handler Discrimination',
  'Detective',
] as const;

export type AKCScentWorkElement = (typeof AKC_SCENT_WORK_ELEMENTS)[number];

/** The AKC Scent Work level rows within each element cell */
export const AKC_SCENT_WORK_LEVELS = ['Novice', 'Advanced', 'Excellent', 'Master'] as const;

export type AKCScentWorkLevel = (typeof AKC_SCENT_WORK_LEVELS)[number];

/** Column header abbreviations matching the official form */
export const ELEMENT_COLUMN_HEADERS: Record<AKCScentWorkElement, string> = {
  Container: 'Cont.',
  Interior: 'Int.',
  Exterior: 'Ext.',
  Buried: 'Buried',
  'Handler Discrimination': 'Handler Disc.',
  Detective: 'Det.',
};

/** A single cell in the class grid: which levels are checked for this trial+element */
export interface GridCell {
  checkedLevels: Set<string>;
  noviceClass: 'A' | 'B' | null;
}
