import type { OpenAssignJudges } from './ShowEditJudgesSection';
import type { ShowEditFocus, ShowEditTab } from '@/components/shows/showEditRoutes';
/**
 * ShowEditPanel - Type Definitions
 */

import type { Show } from '@/types/show-types';
import type { ShowJudgeAssignment } from '@/types/judge-types';
import type { GeneratedPremium } from '@/types/premium-types';
import type { EditPanelDeleteOption } from './EditPanelDelete';
import type { ShowFormFees } from '@/features/_shared/juniorFeeLimit';

export interface ShowEditPanelProps {
  open: boolean;
  onClose: () => void;
  showId: string;
  showName: string;
  initialShowData: Partial<Show>;
  onSave?: (showData: ShowEditSaveData) => Promise<void>;
  enableAutoSave?: boolean;
  showAdvancedFields?: boolean;
  /** Section the panel opens at; set by the `editTab` deep link (F4/F12). */
  initialTab?: ShowEditTab;
  /** Control to scroll to; set by the `editFocus` deep link (MYK9-2836). */
  initialFocus?: ShowEditFocus | null | undefined;
  /** The scroll has ended, so the same link can be followed again. */
  onFocusHandled?: (() => void) | undefined;
  /**
   * "Delete show" in the footer, with the item it deletes. When omitted the
   * panel shows no delete at all -- this panel is reused outside a
   * show-management shell (ClubDetails), where deleting the show is not on offer.
   */
  onDelete?: EditPanelDeleteOption | undefined;
  /**
   * Opens a trial's Edit Trial from the show's dates (MYK9-2375). The panel closes itself first.
   * Omitted by hosts with no trial dialogs, which then offer no day buttons.
   */
  onEditTrial?: ((trialId: string) => void) | undefined;
  /** Opens the Assign judges panel on top, from the Judges section (MYK9-3698). */
  onAssignJudges?: OpenAssignJudges | undefined;
}

export interface ShowEditSaveData extends Partial<Show> {
  publishExperience?: boolean;
  generatedPremium?: GeneratedPremium;
  inkSaver?: boolean;
}

// Form data interface extending ShowInput for edit panel needs
export interface ShowEditFormData extends Record<string, unknown> {
  id?: string;
  name: string;
  status: string;
  organization: string;
  clubId: string;
  startDate: string;
  endDate: string;
  location: string;
  /**
   * MYK9-2635: the saved venue name and address columns Edit show cannot change, so the offline
   * premium draft prints the venue by the same rule as the server. Read-only; never saved.
   */
  savedVenue?: {
    venueName: string | null;
    address: string | null;
    city: string | null;
    state: string | null;
    zipCode: string | null;
  };
  entryOpenDate: string;
  entryCloseDate: string;
  /** `HH:MM` as stored or picked (MYK9-2679); '' while the end has no day. */
  entryOpenTime?: string;
  entryCloseTime?: string;
  preEntryFee: string;
  dayOfShowFee: string;
  juniorHandlerFee?: string;
  assignedJudges: ShowJudgeAssignment[];
  // Additional optional fields
  startingArmbandNumber?: number;
  maxTotalEntries?: number;
  isNationals?: boolean;
  acceptCheckPayments?: boolean;
  acceptCashPayments?: boolean;
  clubName?: string;
  logoUrl?: string;
  /** shows.confirmation_message: note to exhibitors (MYK9-2114). */
  confirmationMessage?: string;
  /** MYK9-2290 ASCA premium facts; '' = not set. */
  ascaSanctionStatus?: string;
  scentsByLevel?: string;
  spectatorsPolicy?: string;
  photographerContact?: string;
  trials?: Show['trials'];
  /** The fees the form opened with; the junior fee limit checks only a changed fee (MYK9-1975). */
  feesAsOpened?: ShowFormFees;
  publishExperience?: boolean;
  generatedPremium?: GeneratedPremium;
  inkSaver?: boolean;
  experiencePublishedContent?: Show['experiencePublishedContent'];
}
