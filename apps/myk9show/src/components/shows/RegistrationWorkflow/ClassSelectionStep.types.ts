import type {
  ClassSelectionData,
  FullClassChoice,
  HandlerInfo,
} from '@/types/show-registration-types';
import type { WorkflowMode } from './RegistrationWorkflow.types';
import type { RegistrationFix } from './ownerAddressPrerequisite';

/** Wizard-held state for the same-class handler question (MYK9-2021). */
export interface HandlerClashControl {
  deferredPairKeys: string[];
  onDeferredChange: (pairKeys: string[]) => void;
  /** The count of unanswered questions, plus the first one's text so the footer can ask it (MYK9-3176). */
  onPendingChange: (count: number, firstQuestion?: string | null) => void;
}

export interface ClassSelectionStepProps {
  selectedDogs: string[];
  classSelections: ClassSelectionData[];
  onSelectionChange: (selections: ClassSelectionData[]) => void;
  showId: string;
  /** MYK9-3045: a random-draw show takes a request for any class, full or not. */
  drawEntry?: boolean;
  /** With the next two: asks who handles the second dog when one owner has two dogs in a class (MYK9-2021). Used by every workflow, since there is no Handlers step. */
  handlerAssignments?: Record<string, HandlerInfo>;
  onHandlerAssignmentChange?: (assignments: Record<string, HandlerInfo>) => void;
  handlerClash?: HandlerClashControl | undefined;
  /** MYK9-2985: told when the entry cart failed to open, so the wizard's footer can point at Try again. */
  onCartOpenFailedChange?: ((failed: boolean) => void) | undefined;
  /** MYK9-3666: told while a full class still needs the secretary's choice, so the wizard holds Next. */
  onFullChoiceUnansweredChange?: ((unanswered: boolean) => void) | undefined;
  /** MYK9-3092: told while a class copy or its undo is writing, so the wizard holds Next. */
  onClassCopyBusyChange?: ((busy: boolean) => void) | undefined;
  /**
   * Which flow is rendering this shared step. Drives the already-entered
   * recovery path: exhibitors are pointed at the show team, staff at Entry
   * Management (telling a secretary to message the show team would open a
   * thread with themselves). Defaults to the exhibitor wizard.
   */
  workflowMode?: WorkflowMode | undefined;
  /**
   * A staff entry with no internet, which is saved on this device: an
   * incomplete owner's address on an AKC class warns instead of blocking
   * (MYK9-1010).
   */
  ownerAddressWarnOnly?: boolean | undefined;
}

export interface RegistrationClassSource {
  id: string;
  element?: string | undefined;
  level?: string | undefined;
  section?: string | undefined;
  className?: string | undefined;
  /**
   * The class's own lifecycle status, as whichever source supplied it spells
   * it — `classes.status` ('in_progress') from the availability read, the
   * canonical `ClassStatusValue` ('In Progress') from replication. Read only
   * through `getClassEntryWindow`, which normalises both (MYK9-516).
   */
  status?: string | undefined;
  /**
   * `classes.entry_fee`, the class's own fee (MYK9-1931); 0 or undefined means
   * the show's fee applies. The availability read does not carry it.
   */
  entryFee?: number | undefined;
}

/** MYK9-3889: the dog's live wait-list row for a class. */
export interface WaitlistPlace {
  status: 'waiting' | 'offered';
  position: number | null;
}

export interface LevelInfo {
  classId: string;
  /** Source class name retained for conservative eligibility checks. */
  className?: string | undefined;
  level: string;
  section: string | undefined;
  displayLabel: string;
  /**
   * What this class costs, the class's own fee where it has one (MYK9-3160).
   * Omitted, the element's fee applies.
   */
  fee?: number | undefined;
  isSelected: boolean;
  isAlreadyEntered: boolean;
  /** MYK9-3889: absent when the dog is not on this class's wait list, or that was not read. */
  waitlistPlace?: WaitlistPlace | undefined;
  requiresJumpHeight?: boolean | undefined;
  /** MYK9-3686: why this class cannot go with one the dog already holds in this trial. */
  conflictReason?: string | undefined;
  /** True when the judge-day capacity for this class is exhausted */
  isJudgeDayFull?: boolean | undefined;
  /** True when either judge-day or per-class capacity is exhausted */
  isFull?: boolean | undefined;
  /** MYK9-3672: the trial's own entry limit is reached, so every class in it is full. */
  isTrialFull?: boolean | undefined;
  /** The full trial was counted on this device, not by the server. */
  isCountedOnDevice?: boolean | undefined;
  /** Number of entries currently on the waitlist for this class */
  waitlistCount?: number | undefined;
  /** True when the class accepts new wait-list requests */
  allowsWaitlist?: boolean | undefined;
  /** MYK9-3666: set by staff on a selected full class. */
  fullClassChoice?: FullClassChoice | undefined;
  /** True when the availability read did not return a trustworthy row for this class. */
  isAvailabilityUnknown?: boolean | undefined;
  /** Entry is unavailable until the dog has a registration for this trial's registry. */
  isRegistrationBlocked?: boolean | undefined;
  /** Calm explanation for a registration block or puppy-class exception. */
  registrationGuidance?: string | null | undefined;
  /** Which fix the block offers: the dog's registration, or the owner's address (MYK9-1010). */
  registrationFix?: RegistrationFix | undefined;
  /**
   * The class has started or finished, so it can no longer be entered
   * (MYK9-516). Distinct from `isFull`: a full class may still take a wait-list
   * request, a running one cannot take anything.
   */
  isClassClosed?: boolean | undefined;
  /** One short sentence saying why the class is closed. */
  classClosedReason?: string | null | undefined;
  /** MYK9-3430: cancelled, so it is left out of who-judges-what. */
  isCancelled?: boolean | undefined;
  /**
   * One line saying what is full and what the exhibitor can do instead
   * (MYK9-515). Derived from the server's availability payload by
   * `buildFullChipReason`, never from a client count of entries.
   */
  fullReason?: string | null | undefined;
}

export interface ElementGroup {
  element: string;
  /** The show's fee: what a level without a fee of its own costs. */
  fee: number;
  levels: LevelInfo[];
  /** True when the element has no levels (e.g., "Detective") — render checkbox inline in header */
  isSingleClass: boolean;
}
