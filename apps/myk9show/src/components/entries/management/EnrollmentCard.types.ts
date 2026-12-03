import type { EnrollmentGroup } from '@/utils/enrollmentGrouping';
import type {
  EntryManagementEntry,
  EntryClass,
  StatusChangeOptions,
} from '@/types/entry-management-types';
import type { EntryStatus } from '@/types/show-registration-types';
import type { CheckInStatus } from '@myk9/core';
import type { EmailLogEntry } from '@/hooks/useEmailStatus';
import type { EnrollmentLedgerControls } from '@/hooks/useEnrollmentLedgerActions';
import type { EnrollmentDialogControls } from './useEnrollmentDialogControls';
import type { EntryDecisionEmailJob, EntryDecisionEmailStatus } from '@/features/lifecycle-emails';

export interface EnrollmentCardProps {
  group: EnrollmentGroup & { exhibitorName?: string };
  onStatusChange: (
    entryId: string,
    status: EntryStatus,
    withdrawalReason?: string,
    options?: StatusChangeOptions
  ) => void;
  onEntryRefunded?: () => void;
  onEntryRestored?: () => void;
  onCheckInStatusChange: (
    entry: EntryManagementEntry,
    cls: EntryClass,
    status: CheckInStatus
  ) => void;
  onOpenArmbandDialog: (entry: EntryManagementEntry) => void;
  /**
   * MYK9-1672: true for an entry whose armband is already owed through another control on the
   * page (the entry form's checklist). The card then renders no "Assign armband" button for it,
   * so the form never shows two controls with one name. "Change armband" is unaffected.
   */
  hideAssignArmband?: ((entry: EntryManagementEntry) => boolean) | undefined;
  onOpenEditEntry?: ((entry: EntryManagementEntry) => void) | undefined;
  onCompEntry?: (entryId: string) => void;
  onUncompEntry?: (entryId: string) => void;
  onEntryRemoved: (entryId: string) => void;
  /** Entry Management delegates day-of check-in to the canonical Check-in desk. */
  showCheckInStatus?: boolean | undefined;
  /** Child Entries that matched the active whole-show search. */
  matchingEntryIds?: ReadonlySet<string> | undefined;
  /** What a marked dog says. Default "Search match"; a link that names dogs says why instead. */
  matchLabel?: string | undefined;
  /**
   * Cash/check payments, refunds and "Payment Due" resets (MYK9-677 ledger),
   * and "Paid in Full: Online" (MYK9-773), all written by the server.
   */
  paymentLedger: EnrollmentLedgerControls;
  emailStatusMap?: Record<string, EmailLogEntry> | undefined;
  /** MYK9-879: entries whose junior fee was charged on the exhibitor's declaration. */
  juniorDeclaredEntryIds?: ReadonlySet<string> | undefined;
  onResendEmail?: ((registrationId: string) => void) | undefined;
  isResendDisabled?: ((registrationId: string) => boolean) | undefined;
  onSendDecisionEmail?:
    ((registrationId: string, message?: string, amountDue?: number) => Promise<void>) | undefined;
  lastDecisionEmailedAt?: string | undefined;
  lifecycleDecisionEmailStatusMap?: Record<string, EntryDecisionEmailStatus> | undefined;
  onReviewLifecycleEmail?:
    ((job: EntryDecisionEmailJob, entry: EntryManagementEntry) => void) | undefined;
  onPrepareCorrectionEmail?:
    ((job: EntryDecisionEmailJob, entry: EntryManagementEntry) => void) | undefined;
  /**
   * Dialog state shared with the entry form's checklist and header menu, so one
   * set of payment/email dialogs serves every door. Omitted, the card owns its own.
   */
  dialogControls?: EnrollmentDialogControls | undefined;
}
