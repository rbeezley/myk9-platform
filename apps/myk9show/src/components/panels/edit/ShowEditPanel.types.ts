import type { ShowEditTab } from '@/components/shows/showEditRoutes';
/**
 * ShowEditPanel - Type Definitions
 */

import type { Show } from '@/types/show-types';
import type { ShowJudgeAssignment } from '@/types/judge-types';
import type { ShowStyle } from '@/features/registries';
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
  /** Tab the panel opens on; set by the `editTab` deep link (F4/F12). */
  initialTab?: ShowEditTab;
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
  entryOpenDate: string;
  entryCloseDate: string;
  preEntryFee: string;
  dayOfShowFee: string;
  /** shows.accepts_day_of_entries (MYK9-2644): off hides the Day-of fee and prints "Pre-entry only". */
  acceptsDayOfEntries?: boolean;
  juniorHandlerFee?: string;
  assignedJudges: ShowJudgeAssignment[];
  // Additional optional fields
  startingArmbandNumber?: number;
  maxEntriesPerDog?: number;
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
  /** Experience style — drives all 4 touchpoints (migration 195) */
  style: ShowStyle;
  publishExperience?: boolean;
  generatedPremium?: GeneratedPremium;
  inkSaver?: boolean;
  experiencePublishedContent?: Show['experiencePublishedContent'];
}
