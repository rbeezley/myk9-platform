import type { PendingPhoto } from './formPhoto';
import type { User as UserType, JudgeQualification } from '@/types/user-types';
import type { EditPanelDeleteOption } from './EditPanelDelete';
import type { EditPanelSaveContext, EditPanelVariant } from './EditPanelWrapper.types';

export interface UserEditPanelProps {
  open: boolean;
  onClose: () => void;
  userId: string;
  userName: string;
  initialUserData: Partial<UserType>;
  onSave?: (userData: Partial<UserType>, context?: EditPanelSaveContext) => Promise<void> | void;
  enableAutoSave?: boolean;
  showAdvancedFields?: boolean;
  /** "Delete person" in the footer. Edit mode only; omit for a viewer who cannot delete. */
  onDelete?: EditPanelDeleteOption | undefined;
  /** 'inline' inside Quick Create's one slide-out; the default is the slide-over panel. */
  variant?: EditPanelVariant | undefined;
  /** `panel` only: the slide-out has finished closing and left the screen. */
  onExited?: (() => void) | undefined;
  /** `inline` only: filled with the form's close request, for the host's Back / Escape / X. */
  closeRequestRef?: import('react').MutableRefObject<(() => void) | null> | undefined;
  /** Shown above the tabs (create mode): the entry flow's possible-duplicate card. */
  notice?: import('react').ReactNode;
  /** Create mode: called as the user leaves Basic Info with Next; false keeps them there. */
  onBeforeNext?: ((data: Partial<UserType>) => boolean) | undefined;
  /** Create mode: called with the form's current values as they change. */
  onDataChange?: ((data: Partial<UserType>) => void) | undefined;
  /**
   * MYK9-2020: hide the "Role assignments are managed from User Management"
   * note. The entry flow adds an exhibitor or handler; roles are not its business.
   */
  hideRoleAssignmentNote?: boolean | undefined;
  /**
   * MYK9-2400: opens the panel on the site admin's Support summary tab and shows it. Passed
   * only by Admin > User Management; the tab also checks the viewer is a site admin. `open`
   * starts the panel on that tab (the Support Inbox deep link).
   */
  supportSummary?: { email: string | null; open?: boolean | undefined } | undefined;
}

// Form data interface matching PersonEditDialog expectations
export interface UserFormData extends Record<string, unknown> {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  state: string;
  zipCode: string;
  /**
   * MYK9-570 / MYK9-664: a date of birth to SET, ISO `YYYY-MM-DD`, or '' to
   * leave what is stored alone. WRITE-ONLY: this panel is the show manager's
   * person editor, and a manager may set a handler's date of birth but never
   * read it back, so the form always starts blank.
   */
  dateOfBirth: string;
  /**
   * MYK9-570 / MYK9-664: junior handler numbers to SET, keyed by `RegistryId`.
   * Write-only for the same reason; a blank input leaves the stored number
   * alone (the save is a merge patch, see `juniorHandlerNumbersPatch`).
   */
  juniorHandlerNumbers: Record<string, string>;
  /** MYK9-2292 (ASCA §1.5.7): a judge's affiliation, free text; '' when none. Judges only. */
  judgeAffiliation: string;
  profileImage?: string;
  /** Chosen but not yet uploaded. */
  pendingPhoto?: PendingPhoto | null;
  judgeQualifications: JudgeQualification[];
  roles: string[];
  // Optional advanced fields
  bio?: string;
  website?: string;
  emergencyContact?: string;
  emergencyPhone?: string;
}
