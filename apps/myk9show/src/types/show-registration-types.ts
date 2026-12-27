import type { CheckInStatus } from './check-in-types';

// Enhanced Entry Status Enums with Foundation Phase support
export enum EntryStatus {
  PENDING = 'pending',
  ACCEPTED = 'accepted',
  REJECTED = 'not_accepted',
  WAITLIST = 'waitlist',
  CANCELLED = 'withdrawn',
  MISSING_INFO = 'missing_info',
  SCRATCHED = 'scratched',
  MOVED = 'moved',
  COMPLETED = 'completed',
  MOVE_UP_REQUESTED = 'move-up-requested',
}

// Enhanced Payment Status with refund support
export enum PaymentStatus {
  PENDING = 'pending',
  PAID_ONLINE = 'paid_online',
  PAID_BY_CHECK = 'paid_by_check',
  PAID_BY_CASH = 'paid_by_cash',
  REFUNDED = 'refunded',
  PARTIAL_REFUND = 'partial_refund',
  WAIVED = 'waived',
}

// Payment method options (exhibitor + secretary/admin options)
export type PaymentMethod =
  | 'credit_card'
  | 'check'
  | 'cash'
  | 'secretary_paid'
  | 'group_payment'
  | 'waived'
  /**
   * MYK9-2149: wizard-side only. "Use the money already on this form (take nothing now)":
   * no money changed hands, so it is never "received" or "paid" on screen, and submission
   * sends no payment and no method (the server settles what the form's money covers).
   */
  | 'form_money';

/** Supplemental payment metadata collected in the PaymentStep wizard. */
export interface PaymentDetails {
  checkNumber?: string;
  paymentDate?: string;
  /** Reference / receipt number (used for secretary_paid and group_payment) */
  paymentReference?: string;
  /** Group/club reference number (used for group_payment) */
  groupReference?: string;
  paymentNotes?: string;
  /**
   * MYK9-677: how a "Secretary Payment (Already Received)" arrived. Required
   * when money changed hands, so the payments ledger and the Financial Report
   * record cash or check rather than an unnamed channel.
   */
  receivedMethod?: 'cash' | 'check';
  /**
   * MYK9-878: a show secretary / site admin explicitly charges the show's junior
   * handler fee for these entries. A fee choice, never derived from age; the
   * server re-checks who is asking.
   */
  chargeJuniorFee?: boolean;
}

// Registration context for role-based workflows
export interface RegistrationContext {
  mode: 'exhibitor' | 'secretary_new';
  permissions: string[];
  scopedClubs?: string[] | undefined;
  showId: string;
  userId: string;
}

export interface ShowRegistration {
  id: string;
  showId: string;
  userId: string;
  /**
   * The exhibitor's people.id that the enrollment is filed under. For
   * exhibitor self-service this equals the dog owner's people.id (= the
   * caller's databaseUserId). For mail-in this is the dog owner's
   * people.id, which differs from the wizard caller (the secretary's
   * auth.user.id stays in `userId` for draft scoping and telemetry).
   * Optional for backward compat with persisted local-storage drafts that
   * predate this field — store actions fall back to `userId` when null.
   */
  handlerId?: string | undefined;
  registrationNumber?: string | undefined;
  status: 'draft' | 'submitted' | 'confirmed' | 'cancelled';
  entryStatus?: EntryStatus | undefined; // New field for entry acceptance status
  totalFees: number;
  paymentStatus: 'pending' | 'paid' | 'refunded' | PaymentStatus; // Backward compatible
  paymentMethod?: PaymentMethod | undefined;
  paymentReference?: string | undefined;
  createdAt: Date;
  updatedAt: Date;
  submittedAt?: Date | undefined;
  confirmedAt?: Date | undefined;
  notes?: string | undefined;
  entries: ShowEntry[];
  // New fields for status tracking
  statusHistory?: StatusChange[] | undefined;
  createdByUserId?: string | undefined; // Track who created the registration (for secretary registrations)
  lastModifiedByUserId?: string | undefined;
}

// Handler management types
export interface Handler {
  id: string;
  name: string;
  email?: string | undefined;
  phone?: string | undefined;
  isOwner: boolean; // True if handler is the dog owner
  validatedAt?: Date | undefined; // When handler was validated
}

// Simple handler info for assignments.
// Keyed by handler key (dogId|classId) for per-entry granularity.
/**
 * MYK9-2672: the placeholder a handler row carries when the owner's real name is unknown. It is a
 * UI label, never a name: the cart sends no handler name for it, so fulfillment looks the person up.
 */
export const OWNER_HANDLER_FALLBACK_LABEL = 'Owner';

export interface HandlerInfo {
  handlerId: string;
  handlerName: string;
  isOwner: boolean;
}

// Handler key helpers for per-entry (dog+class) handler assignments
export const makeHandlerKey = (dogId: string, classId: string): string => `${dogId}|${classId}`;
export const parseHandlerKey = (key: string): { dogId: string; classId: string } => {
  const [dogId, classId] = key.split('|');
  return { dogId, classId };
};

// Armband assignment types
export interface ArmbandAssignment {
  number: string;
  showDay?: Date | undefined; // For multi-day shows
  trialId?: string | undefined; // Can be scoped to specific trial/ring
  rangeStart?: number | undefined; // For range management
  rangeEnd?: number | undefined;
  prefix?: string | undefined; // For prefixed numbers (e.g., "A-101")
  isManualOverride?: boolean | undefined;
}

export interface ShowEntry {
  id: string;
  registrationId: string;
  dogId: string;
  dogName: string; // Denormalized for display
  trialId: string;
  trialName: string; // Denormalized for display
  classes: ClassEntry[];
  handlerName: string;
  handlerId?: string | undefined;
  // Enhanced handler management
  handler?: Handler | undefined; // Full handler object
  isHandlerValidated?: boolean | undefined;
  handlerOverrideReason?: string | undefined; // If handler != owner
  // Enhanced armband management
  armband?: string | undefined; // Backward compatible
  armbandAssignment?: ArmbandAssignment | undefined; // New detailed assignment
  specialRequests?: string | undefined;

  // Sync metadata for Local-First architecture
  _version?: number | undefined;
  _lastModified?: Date | undefined;
  _lastModifiedBy?: string | undefined;
  _syncStatus?: 'synced' | 'pending' | 'error' | 'conflict' | undefined;
  _localOnly?: boolean | undefined;
}

export interface ClassEntry {
  id: string;
  entryId: string;
  classId: string;
  className: string; // Denormalized for display
  classNumber: string;
  fee: number;
  jumpHeight?: string | undefined;
  preferredJudge?: string | undefined;
  moveUpRequested?: boolean | undefined;
  runOrder?: number | undefined;
  status: 'entered' | 'scratched' | 'moved' | 'absent';
  // Check-in status for this specific class entry
  checkInStatus?: CheckInStatus | undefined;
  checkInTime?: Date | undefined;
  checkInNotes?: string | undefined;
  checkInByUserId?: string | undefined;

  // Sync metadata for Local-First architecture
  _version?: number | undefined;
  _lastModified?: Date | undefined;
  _lastModifiedBy?: string | undefined;
  _syncStatus?: 'synced' | 'pending' | 'error' | 'conflict' | undefined;
  _localOnly?: boolean | undefined;
}

export interface RegistrationDocument {
  id: string;
  registrationId: string;
  type: 'vaccination' | 'registration' | 'health_certificate' | 'other';
  fileName: string;
  fileUrl: string;
  uploadedAt: Date;
  verified: boolean;
  notes?: string | undefined;
}

export interface RegistrationFormData {
  selectedDogs: string[];
  entries: Omit<ShowEntry, 'id' | 'registrationId'>[];
  documents: File[];
  paymentMethod?: PaymentMethod | undefined;
  specialRequests?: string | undefined;
  registrationNumber?: string | undefined;
  // Optional workflow state for draft persistence
  _workflowState?:
    | {
        currentStep: string;
        stepCompletionState: Record<string, boolean>;
        classSelections: ClassSelectionData[];
        handlerAssignments: Record<string, HandlerInfo>;
        paymentStatus: PaymentStatus;
        entryStatus: EntryStatus;
        /** MYK9-879: dogs whose handler the exhibitor declared a junior. */
        juniorHandlerDogIds?: string[] | undefined;
      }
    | undefined;
}

/** MYK9-3666: what staff chose for a full class. */
export type FullClassChoice = 'waitlist' | 'enter';

export interface ClassSelectionData {
  dogId: string;
  trialId: string;
  selectedClasses: {
    classId: string;
    jumpHeight?: string | undefined;
    moveUpRequested?: boolean | undefined;
    /** Staff only, and only for a class that was full when picked. */
    fullClassChoice?: FullClassChoice | undefined;
  }[];
}

export interface FeeCalculation {
  subtotal: number;
  discounts: {
    type: string;
    amount: number;
    description: string;
  }[];
  taxes: number;
  total: number;
  breakdown: {
    dogId: string;
    dogName: string;
    classes: {
      className: string;
      fee: number;
    }[];
    subtotal: number;
  }[];
}

// Status change tracking
export interface StatusChange {
  id: string;
  registrationId: string;
  changeType: 'entry_status' | 'payment_status' | 'registration_status';
  fromStatus: string;
  toStatus: string;
  changedAt: Date;
  changedByUserId: string;
  changedByUserName?: string | undefined; // Denormalized for display
  reason?: string | undefined;
  notes?: string | undefined;
}

// Notification preferences
export interface NotificationPreferences {
  email: boolean;
  sms: boolean;
  statusChanges: boolean;
  paymentReceipts: boolean;
  remindersBefore: number; // Days before show
}

// Migration helpers for backward compatibility
export const migratePaymentStatus = (oldStatus: string): PaymentStatus => {
  const statusMap: Record<string, PaymentStatus> = {
    pending: PaymentStatus.PENDING,
    paid: PaymentStatus.PAID_ONLINE, // Default paid to online
    refunded: PaymentStatus.REFUNDED,
  };
  return statusMap[oldStatus] || PaymentStatus.PENDING;
};

export const isLegacyPaymentStatus = (status: string): boolean => {
  return ['pending', 'paid', 'refunded'].includes(status);
};
