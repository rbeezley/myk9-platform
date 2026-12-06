import type { EntryStatus } from '@myk9/core';
import type { NotRunningReason } from '../pages/EntryList/runQueue';

// Entry status type — canonical definition in @myk9/core
export type { EntryStatus } from '@myk9/core';

export interface Entry {
  /** UUID in the unified platform DB (Phase 1 id-model migration). */
  id: string;
  /** `null` when the entry has no armband assigned. Never coerced to 0. */
  armband: number | null;
  /** The armband as issued (`12A`); the run order sorts by it (MYK9-2630). */
  armbandLabel?: string | null | undefined;
  callName: string;
  breed: string;
  handler: string;
  jumpHeight?: string;
  preferredTime?: string;
  isScored: boolean;
  // New unified status field
  status: EntryStatus;
  // Deprecated fields (for backward compatibility during migration)
  /** @deprecated Use status instead */
  inRing?: boolean;
  /** @deprecated Use status instead */
  checkedIn?: boolean;
  /** @deprecated Use status instead */
  checkinStatus?: EntryStatus;

  /** Not yet approved (Pending): holds no place in the running line (MYK9-2391). */
  awaitingApproval?: boolean;
  /**
   * The host's shared line verdict (`toRunOrderRow`, MYK9-2630). When set, the run queue reads it
   * and `inRing` rather than `status`, so anything that changes `status` locally sets both too.
   */
  inLine?: boolean | undefined;
  /**
   * Out of the line for a reason no check-in change can undo (held, scored, withdrawn, deleted),
   * so a local status change never puts the dog back in line (MYK9-2630).
   */
  lineClosed?: boolean | undefined;

  resultText?: string;
  searchTime?: string;
  /** UKC element time in seconds (string, like searchTime); absent for AKC and ASCA. */
  elementTime?: string;
  faultCount?: number;
  placement?: number;
  /**
   * The place an unresolved ribbon tie is tied for (MYK9-2803): set only while the coin flip is
   * unrecorded, and then `placement` is an arbitrary order that must not show as decided.
   */
  tiedFor?: number;
  classId: string;
  className: string;
  section?: string;
  element?: string;
  level?: string;
  timeLimit?: string;
  timeLimit2?: string;
  timeLimit3?: string;
  areas?: number;
  exhibitorOrder?: number;
  actualClassId?: string; // The real class ID for real-time subscriptions
  competitionType?: string; // Competition type for nationals detection
  trialDate?: string; // Trial date from view
  trialNumber?: string | number; // Trial number from view
  // Nationals-specific scoring fields
  correctFinds?: number;
  incorrectFinds?: number;
  noFinishCount?: number;
  totalPoints?: number;
  // Reason fields
  nqReason?: string;
  excusedReason?: string;
  withdrawnReason?: string;
  // Visibility flags - control what results are visible based on user role and timing settings
  showPlacement?: boolean;
  showQualification?: boolean;
  showTime?: boolean;
  showFaults?: boolean;
  /**
   * MYK9-1162: the server says this entry's dog has no registration number for
   * the trial's registry. The dog keeps its run-order place but cannot be scored
   * until the secretary adds the number. Absent means not held.
   */
  awaitingRegistrationNumber?: boolean;
  /**
   * The entry lifecycle (scratched, withdrawn, absent) says this dog will not run, whatever the
   * check-in column holds (MYK9-1809). Only the secretary can bring the entry back, so no
   * check-in status change helps. Absent means the host did not say, which reads as running.
   */
  notRunningByEntryStatus?: boolean;
  /**
   * Why the dog is not running, so its row reads its own word: Pulled, Withdrawn, Absent or
   * Moved (MYK9-1940). Absent means the dog is running.
   */
  notRunningReason?: NotRunningReason;
  /** For a moved dog, the class it went to, so the badge reads "Moved to {class}" (MYK9-1940). */
  movedToClassName?: string;
  /** Scoring/ring timestamps used by the class-completion elapsed-time summary. */
  scoredAt?: string;
  ringEntryTime?: string;
  ringExitTime?: string;
}
