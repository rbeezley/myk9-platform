import {
  CheckCircle2,
  CreditCard,
  DollarSign,
  Mail,
  PencilLine,
  Ticket,
  Trash2,
  Undo2,
  XCircle,
} from 'lucide-react';
import type { EntityAction } from '@/components/ui/RowActionMenu';
import { EntryStatus } from '@/types/show-registration-types';
import type { BulkActionResult, EntryManagementEntry } from '@/types/entry-management-types';
import { canPullEntry } from './checkInDesk/deskEditable';
import { isPaymentRequestable } from './paymentRequestEligibility';
import { isStripeRefundable } from './refundEligibility';
import { isCompable } from './compEligibility';
import { getEligibleForBulkAction } from './bulkActionEligibility';
import { STATUS_COMMAND_LABELS } from './reviewStateLabels';
import {
  getClosedShowEntryBlock,
  getClosedShowStatusBlock,
} from '@/features/show-map/closedShowEntryBlock';

/** Handlers an EntityAction<EntryManagementEntry, ...> definition may call. Every
 * handler is optional — a page wires up only the callbacks it supports, and
 * `applicableWhen` treats a missing handler as "not applicable" so the action
 * disappears from the row menu rather than firing into a no-op. */
export interface EntryActionHandlers {
  onStatusChange?: ((entryId: string, status: EntryStatus) => void) | undefined;
  onOpenArmbandDialog?: ((entry: EntryManagementEntry) => void) | undefined;
  onOpenEditEntry?: ((entry: EntryManagementEntry) => void) | undefined;
  onOpenCompDialog?: ((entry: EntryManagementEntry) => void) | undefined;
  onUncompEntry?: ((entryId: string) => void) | undefined;
  onRemoveEntry?: ((entryId: string) => void) | undefined;
  onResendEmail?: ((registrationId: string) => void) | undefined;
  isResendDisabled?: ((registrationId: string) => boolean) | undefined;
  onOpenRequestPayment?: ((entry: EntryManagementEntry) => void) | undefined;
  onOpenRefund?: ((entry: EntryManagementEntry) => void) | undefined;
  onBulkStatusChange?: (
    entryIds: string[],
    status: EntryStatus,
    onFullSuccess?: () => void
  ) => BulkActionResult | Promise<BulkActionResult>;
  onClear?: () => void;
  /** The show is closed (MYK9-2622): Accept and "Back to pending" are refused with a reason. */
  isShowClosed?: boolean | undefined;
}

/** Entry actions that can be offered directly from the status badge. */
export type EntryActionDefinition = EntityAction<EntryManagementEntry, EntryActionHandlers> & {
  statusTarget?: EntryStatus;
};

export type EntryStatusActionDefinition = EntryActionDefinition & {
  statusTarget: EntryStatus;
};

const canMoveToWaitlist = (status: EntryStatus) =>
  status === EntryStatus.PENDING || status === EntryStatus.MISSING_INFO;

/** Runs a bulk status/check-in mutation and clears the selection unless the
 * handler explicitly reports failure (`result === false`) — mirrors the prior
 * EntryBulkActionMenu orchestration so retry-on-failure behavior is unchanged. */
async function runBulkAndClear(
  handlers: EntryActionHandlers,
  action: (onFullSuccess: () => void) => BulkActionResult | Promise<BulkActionResult> | undefined
): Promise<void> {
  let cleared = false;
  const onFullSuccess = () => {
    cleared = true;
    handlers.onClear?.();
  };
  try {
    const result = await action(onFullSuccess);
    // Preserve the existing orchestration contract for lightweight/mock handlers
    // that return success without consuming the callback. The real dispatcher
    // invokes it itself, which also covers a later successful toast retry.
    if (result !== false && !cleared) handlers.onClear?.();
  } catch {
    // Parent action handlers own user-visible error copy; keeping selection enables retry.
  }
}

/** A replaced expired offer is history: any status but its own would claim the class twice. */
function canChangeStatus(entry: EntryManagementEntry, handlers: EntryActionHandlers): boolean {
  return Boolean(handlers.onStatusChange) && !entry.supersededOffer;
}

/**
 * Entry Management's shared action catalog. Ports `bulkActionEligibility.ts`'s
 * predicates into `applicableWhen`/`bulk.applicableWhen` (that module's exports
 * stay in place for external callers). Row and bulk eligibility for the same
 * action can differ on purpose — e.g. the row "Accept entry" action is offered
 * for any non-accepted status, while the bulk "Accept selected" excludes
 * closed/terminal statuses (see `CLOSED_STATUSES`) to avoid corrupting scored
 * or moved-queue entries via a batch write.
 */
export const entryActions: ReadonlyArray<EntryActionDefinition> = [
  {
    id: 'edit',
    label: 'Change handler…',
    sectionLabel: 'Entry',
    icon: <PencilLine className="h-4 w-4" />,
    applicableWhen: (_entry, handlers) => Boolean(handlers.onOpenEditEntry),
    run: (entry, handlers) => handlers.onOpenEditEntry?.(entry),
  },
  {
    id: 'accept',
    label: STATUS_COMMAND_LABELS[EntryStatus.ACCEPTED],
    sectionLabel: 'Entry',
    icon: <CheckCircle2 className="h-4 w-4" />,
    statusTarget: EntryStatus.ACCEPTED,
    applicableWhen: (entry, handlers) =>
      canChangeStatus(entry, handlers) && entry.entryStatus !== EntryStatus.ACCEPTED,
    blockedReason: (_entry, handlers) =>
      getClosedShowStatusBlock(handlers.isShowClosed, EntryStatus.ACCEPTED),
    run: (entry, handlers) => handlers.onStatusChange?.(entry.id, EntryStatus.ACCEPTED),
    bulk: {
      applicableWhen: (entry, handlers) =>
        !handlers.isShowClosed && getEligibleForBulkAction([entry], 'approve').length === 1,
      label: (eligibleCount, selectedCount) =>
        eligibleCount > 0
          ? `Accept ${eligibleCount} of ${selectedCount} ${selectedCount === 1 ? 'entry' : 'entries'}`
          : 'Accept selected',
      unavailableReason: handlers =>
        getClosedShowEntryBlock(handlers.isShowClosed, 'accept') ??
        'No selected entries can be accepted',
      run: (eligible, handlers) =>
        runBulkAndClear(handlers, onFullSuccess =>
          handlers.onBulkStatusChange?.(
            eligible.map(entry => entry.id),
            EntryStatus.ACCEPTED,
            onFullSuccess
          )
        ),
    },
  },
  {
    id: 'waitlist',
    label: 'Move to waitlist',
    sectionLabel: 'Entry',
    icon: <Ticket className="h-4 w-4" />,
    applicableWhen: (entry, handlers) =>
      canChangeStatus(entry, handlers) && canMoveToWaitlist(entry.entryStatus),
    run: (entry, handlers) => handlers.onStatusChange?.(entry.id, EntryStatus.WAITLIST),
  },
  {
    id: 'pending',
    label: STATUS_COMMAND_LABELS[EntryStatus.PENDING],
    sectionLabel: 'Entry',
    icon: <Undo2 className="h-4 w-4" />,
    statusTarget: EntryStatus.PENDING,
    applicableWhen: (entry, handlers) =>
      canChangeStatus(entry, handlers) && entry.entryStatus !== EntryStatus.PENDING,
    blockedReason: (_entry, handlers) =>
      getClosedShowStatusBlock(handlers.isShowClosed, EntryStatus.PENDING),
    run: (entry, handlers) => handlers.onStatusChange?.(entry.id, EntryStatus.PENDING),
  },
  {
    id: 'pull',
    label: STATUS_COMMAND_LABELS[EntryStatus.SCRATCHED],
    sectionLabel: 'Entry',
    icon: <XCircle className="h-4 w-4" />,
    statusTarget: EntryStatus.SCRATCHED,
    applicableWhen: (entry, handlers) => canChangeStatus(entry, handlers) && canPullEntry(entry),
    run: (entry, handlers) => handlers.onStatusChange?.(entry.id, EntryStatus.SCRATCHED),
  },
  {
    id: 'armband',
    label: entry => (entry.armbandNumber ? 'Change armband' : 'Assign armband'),
    sectionLabel: 'Show day',
    icon: <PencilLine className="h-4 w-4" />,
    applicableWhen: (_entry, handlers) => Boolean(handlers.onOpenArmbandDialog),
    run: (entry, handlers) => handlers.onOpenArmbandDialog?.(entry),
  },
  {
    id: 'comp',
    label: entry => (entry.comped ? 'Undo free entry' : 'Make free'),
    sectionLabel: 'Payment',
    icon: <DollarSign className="h-4 w-4" />,
    applicableWhen: (entry, handlers) =>
      entry.comped
        ? Boolean(handlers.onUncompEntry)
        : Boolean(handlers.onOpenCompDialog) && isCompable(entry),
    run: (entry, handlers) =>
      entry.comped ? handlers.onUncompEntry?.(entry.id) : handlers.onOpenCompDialog?.(entry),
  },
  {
    id: 'request-payment',
    label: 'Request payment…',
    sectionLabel: 'Payment',
    icon: <CreditCard className="h-4 w-4" />,
    applicableWhen: (entry, handlers) =>
      Boolean(handlers.onOpenRequestPayment) && isPaymentRequestable(entry),
    run: (entry, handlers) => handlers.onOpenRequestPayment?.(entry),
  },
  {
    id: 'refund',
    label: 'Refund payment…',
    sectionLabel: 'Payment',
    icon: <Undo2 className="h-4 w-4" />,
    applicableWhen: (entry, handlers) =>
      Boolean(handlers.onOpenRefund) && isStripeRefundable(entry),
    run: (entry, handlers) => handlers.onOpenRefund?.(entry),
  },
  {
    id: 'resend-email',
    label: 'Resend confirmation',
    sectionLabel: 'Communication',
    icon: <Mail className="h-4 w-4" />,
    applicableWhen: entry => Boolean(entry.registrationId),
    disabledWhen: (entry, handlers) =>
      !handlers.onResendEmail || handlers.isResendDisabled?.(entry.registrationId) === true,
    run: (entry, handlers) => handlers.onResendEmail?.(entry.registrationId),
  },
  {
    id: 'reject',
    label: STATUS_COMMAND_LABELS[EntryStatus.REJECTED],
    sectionLabel: 'Danger',
    icon: <XCircle className="h-4 w-4" />,
    statusTarget: EntryStatus.REJECTED,
    variant: 'destructive',
    applicableWhen: (entry, handlers) =>
      canChangeStatus(entry, handlers) && entry.entryStatus !== EntryStatus.REJECTED,
    run: (entry, handlers) => handlers.onStatusChange?.(entry.id, EntryStatus.REJECTED),
    bulk: {
      applicableWhen: entry => getEligibleForBulkAction([entry], 'reject').length === 1,
      label: (eligibleCount, selectedCount) =>
        eligibleCount > 0
          ? `Reject ${eligibleCount} of ${selectedCount} ${selectedCount === 1 ? 'entry' : 'entries'}`
          : 'Reject selected',
      unavailableReason: 'No selected entries can be rejected',
      run: (eligible, handlers) =>
        runBulkAndClear(handlers, onFullSuccess =>
          handlers.onBulkStatusChange?.(
            eligible.map(entry => entry.id),
            EntryStatus.REJECTED,
            onFullSuccess
          )
        ),
    },
  },
  {
    id: 'remove',
    label: 'Remove entry',
    sectionLabel: 'Danger',
    icon: <Trash2 className="h-4 w-4" />,
    variant: 'destructive',
    applicableWhen: (_entry, handlers) => Boolean(handlers.onRemoveEntry),
    run: (entry, handlers) => handlers.onRemoveEntry?.(entry.id),
  },
];

/**
 * Resolve the inline status choices from the same definitions used by row and
 * bulk actions. Actions that require a separate reason/dialog stay out of this
 * fast path until their existing input flow can be preserved.
 */
export function resolveEntryStatusActions(
  entry: EntryManagementEntry,
  handlers: Pick<EntryActionHandlers, 'onStatusChange'>
): EntryStatusActionDefinition[] {
  return entryActions.filter(
    (action): action is EntryStatusActionDefinition =>
      action.statusTarget !== undefined && action.applicableWhen(entry, handlers)
  );
}
