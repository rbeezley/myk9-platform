import React, { useMemo, useState } from 'react';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ChevronDown, ChevronUp, Receipt } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatRelativeTime } from '@/utils/format';
import { EntryListCard } from './EntryListCard';
import { DogBulkStatusMenu } from './DogBulkStatusMenu';
import { groupEnrollmentEntriesByDog } from './enrollmentDogGroups';
import { getPaymentStatusBadge } from '@/utils/entryManagementUtils';
import { PaymentStatus } from '@/types/show-registration-types';
import type { EnrollmentCardProps } from './EnrollmentCard.types';
import { useEnrollmentDialogControls } from './useEnrollmentDialogControls';
import { useLedgerDialogSave } from './useLedgerDialogSave';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  AMOUNT_NOT_AVAILABLE,
  SAVED_ON_DEVICE_PAYMENT_NOTE,
  EMPTY_FULL_PAYMENT_DIALOG,
  EMPTY_PARTIAL_DIALOG,
  EMPTY_REFUND_DIALOG,
  resolveRefund,
  type RefundDialog,
} from './enrollmentPayment';
import { EnrollmentFullPaymentDialog } from './EnrollmentFullPaymentDialog';
import { EnrollmentPartialPaymentDialog } from './EnrollmentPartialPaymentDialog';
import { EnrollmentRefundDialog } from './EnrollmentRefundDialog';
import { EntryFormClassRefunds } from './entryFormClassRefunds';
import { EnrollmentEmailDialog } from './EnrollmentEmailDialog';
import { EnrollmentLedgerConfirmDialog } from './EnrollmentLedgerConfirmDialog';
import { formatConfirmationNumberLabel } from '@/features/registration/confirmationNumberDisplay';
import { EnrollmentCommunicationSection } from './EnrollmentCommunicationSection';
import { groupEntriesByEmailRecipient, latestDecisionEmailedAt } from '@/features/lifecycle-emails';
import { joinNames } from '@/features/lifecycle-emails/multiEntryDecision';

export const EnrollmentCard: React.FC<EnrollmentCardProps> = ({
  group,
  onStatusChange,
  onEntryRefunded,
  onEntryRestored,
  onCheckInStatusChange,
  onOpenArmbandDialog,
  hideAssignArmband,
  onOpenEditEntry,
  onCompEntry,
  onUncompEntry,
  onEntryRemoved,
  showCheckInStatus = true,
  matchingEntryIds,
  matchLabel = 'Search match',
  paymentLedger,
  emailStatusMap,
  juniorDeclaredEntryIds,
  onResendEmail,
  isResendDisabled,
  onSendDecisionEmail,
  lastDecisionEmailedAt,
  lifecycleDecisionEmailStatusMap,
  onReviewLifecycleEmail,
  onPrepareCorrectionEmail,
  dialogControls,
}) => {
  const [expanded, setExpanded] = useState(true);
  const [refundDialog, setRefundDialog] = useState<RefundDialog>(EMPTY_REFUND_DIALOG);
  const refundSave = useLedgerDialogSave();
  // Standalone fallback: unused when the parent passes `dialogControls`. Called
  // unconditionally on purpose (hook rules); do not make it conditional.
  const ownControls = useEnrollmentDialogControls(group, paymentLedger);
  const {
    enrollmentId,
    canRecordPayment,
    totalDollars,
    paidDollars,
    refundableDollars,
    remainingDollars,
    fullPaymentDollars,
    amountUnknown,
    today,
    fullDialog,
    setFullDialog,
    fullSaveStatus,
    partialDialog,
    setPartialDialog,
    partialSaveStatus,
    askMarkPaidOnline,
    askMarkPaymentDue,
    ledgerConfirm,
    closeLedgerConfirm,
    confirmLedgerChange,
    openFullPayment,
    openPartialPayment,
    confirmFullPayment,
    confirmPartialPayment,
    email,
  } = dialogControls ?? ownControls;
  // The form belongs to the exhibitor; a handler is named on each entry line instead.
  // MYK9-2506: one email per dog owner on the form, each about only their own dogs.
  const emailRecipients = groupEntriesByEmailRecipient(group.entries);
  const reachable = emailRecipients.filter(recipient => recipient.email);
  const reachableNames = reachable.flatMap(recipient => (recipient.name ? [recipient.name] : []));
  const exhibitorLabel = group.exhibitorName ?? group.entries[0]?.ownerName ?? 'Unknown exhibitor';
  const dogGroups = useMemo(() => groupEnrollmentEntriesByDog(group.entries), [group.entries]);
  // Partial payment is a fact about the MONEY, not about the headline label: a
  // group can read "Paid by check" while only part of the total has arrived, and
  // gating this on the status hid the shortfall exactly when it mattered
  // (MYK9-495 round 2).
  const isPartiallyPaid = !amountUnknown && paidDollars > 0 && paidDollars < totalDollars;
  // MYK9-1930: an owed desk entry not uploaded yet has no entry form to record money on.
  const awaitingFormOnDevice =
    !group.enrollmentId &&
    group.paymentStatus === PaymentStatus.PENDING &&
    group.entries.some(entry => entry.savedOnDeviceOnly === true);

  const openRefundDialog = (isPartial: boolean) => {
    refundSave.reset();
    setRefundDialog({
      ...EMPTY_REFUND_DIALOG,
      open: true,
      // MYK9-2152: no pre-fill from a figure that is not the form's money.
      amount: isPartial || amountUnknown ? '' : refundableDollars.toFixed(2),
      isPartial,
    });
  };
  // MYK9-2152: a full refund opened before the payment record loaded pre-fills once it does.
  const [refundAmountWasUnknown, setRefundAmountWasUnknown] = useState(amountUnknown);
  if (refundAmountWasUnknown !== amountUnknown) {
    setRefundAmountWasUnknown(amountUnknown);
    if (!amountUnknown && refundDialog.open && !refundDialog.isPartial && !refundDialog.amount) {
      setRefundDialog({ ...refundDialog, amount: refundableDollars.toFixed(2) });
    }
  }

  const confirmRefund = () => {
    const result = resolveRefund(
      refundDialog.amount,
      refundableDollars,
      refundDialog.method,
      refundDialog.notes,
      today
    );
    if (amountUnknown || !result || !enrollmentId) return;
    // MYK9-2156: closes only once the write succeeds; a failure keeps what was typed.
    void refundSave.save(
      () => paymentLedger.record(enrollmentId, result),
      () => setRefundDialog(EMPTY_REFUND_DIALOG)
    );
  };

  return (
    <Card className="border border-border/60">
      <CardContent className="p-0">
        <section aria-labelledby="focused-registration-entries">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div>
              <h3 id="focused-registration-entries" className="font-semibold">
                Entries
              </h3>
              <p className="text-sm text-muted-foreground">
                {exhibitorLabel}
                {group.confirmationNumber && (
                  <> · {formatConfirmationNumberLabel(group.confirmationNumber)}</>
                )}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                size="icon"
                variant="ghost"
                className="h-11 w-11"
                onClick={() => setExpanded(value => !value)}
                aria-label={expanded ? 'Collapse' : 'Expand'}
              >
                {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </Button>
            </div>
          </div>

          {expanded && (
            <div className="space-y-3 border-t border-border/50 px-4 py-3">
              {dogGroups.map(dogGroup => {
                const dogHasSearchMatch = dogGroup.entries.some(entry =>
                  matchingEntryIds?.has(entry.id)
                );
                return (
                  <section
                    key={dogGroup.dogKey}
                    className={cn(
                      'border-t border-border/50 pt-3 first:border-t-0 first:pt-0',
                      dogHasSearchMatch && 'rounded-lg bg-primary/5 ring-1 ring-primary/30'
                    )}
                  >
                    <div className="mb-2 flex items-center justify-between gap-3">
                      <h4 className="text-sm font-semibold">{dogGroup.dogName}</h4>
                      <span className="flex items-center gap-2 text-xs text-muted-foreground">
                        {dogHasSearchMatch && <span className="text-primary">{matchLabel}</span>}
                        <span>
                          {dogGroup.entries.length}{' '}
                          {dogGroup.entries.length === 1 ? 'entry' : 'entries'}
                        </span>
                        <DogBulkStatusMenu
                          dogName={dogGroup.dogName}
                          entries={dogGroup.entries}
                          onStatusChange={onStatusChange}
                        />
                      </span>
                    </div>
                    <EntryListCard
                      entries={dogGroup.entries}
                      matchingEntryIds={matchingEntryIds}
                      matchLabel={matchLabel}
                      onStatusChange={onStatusChange}
                      onEntryRefunded={onEntryRefunded}
                      onEntryRestored={onEntryRestored}
                      onCheckInStatusChange={onCheckInStatusChange}
                      onOpenArmbandDialog={onOpenArmbandDialog}
                      hideAssignArmband={hideAssignArmband}
                      onOpenEditEntry={onOpenEditEntry}
                      onCompEntry={onCompEntry}
                      onUncompEntry={onUncompEntry}
                      onEntryRemoved={onEntryRemoved}
                      showCheckInStatus={showCheckInStatus}
                      hidePaymentBadge={true}
                      hideHeader={true}
                      emailStatusMap={emailStatusMap}
                      juniorDeclaredEntryIds={juniorDeclaredEntryIds}
                      onResendEmail={onResendEmail}
                      isResendDisabled={isResendDisabled}
                      lifecycleDecisionEmailStatusMap={lifecycleDecisionEmailStatusMap}
                      onReviewLifecycleEmail={onReviewLifecycleEmail}
                      onPrepareCorrectionEmail={onPrepareCorrectionEmail}
                    />
                  </section>
                );
              })}
            </div>
          )}
        </section>
      </CardContent>

      <CardHeader className="border-t border-border/60 px-4 py-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3">
            <Receipt className="h-4 w-4 text-muted-foreground shrink-0" />
            <div>
              <h3 className="font-semibold">Payment</h3>
              <span className="text-sm text-muted-foreground">{exhibitorLabel}</span>
              {group.confirmationNumber && (
                <span className="text-xs text-muted-foreground ml-2">
                  {formatConfirmationNumberLabel(group.confirmationNumber)}
                </span>
              )}
              {group.paymentReference && (
                <span className="text-xs text-muted-foreground ml-2 font-mono">
                  {group.paymentReference.slice(0, 16)}&hellip;
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              {/* Payment is recorded on the entry form, so the controls exist only where
                  there is one. Online-checkout groups have no form until their card
                  payment lands (the checkout sync gives them one), and "Refunded…" would
                  read like a real card refund; their status follows Stripe via the
                  per-entry Withdrawn → refund flow. A desk entry gets its form from the
                  server when it syncs (MYK9-1930); until then it says so. */}
              {!group.enrollmentId || !canRecordPayment ? (
                <>
                  {getPaymentStatusBadge(group.paymentStatus)}
                  {awaitingFormOnDevice && (
                    <span className="text-xs text-muted-foreground">
                      {SAVED_ON_DEVICE_PAYMENT_NOTE}
                    </span>
                  )}
                </>
              ) : (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="min-h-11 gap-2 px-3"
                      aria-label="Change payment"
                    >
                      {getPaymentStatusBadge(group.paymentStatus)}
                      <span className="text-xs font-medium">Change</span>
                      <ChevronDown className="h-3 w-3 text-muted-foreground" aria-hidden />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {/* Grouped into three concerns so this 7-action money menu
                        reads as sections, not one flat list: Mark paid (record a
                        full payment), Adjust (partial / refunds), Reset (back to
                        unpaid). Handlers and dialogs are unchanged. */}
                    <DropdownMenuGroup>
                      <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
                        Mark paid
                      </DropdownMenuLabel>
                      <DropdownMenuItem onClick={() => openFullPayment('cash')}>
                        Paid in Full: Cash…
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => openFullPayment('check')}>
                        Paid in Full: Check…
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={askMarkPaidOnline}>
                        Paid in Full: Online…
                      </DropdownMenuItem>
                    </DropdownMenuGroup>
                    <DropdownMenuSeparator />
                    <DropdownMenuGroup>
                      <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
                        Adjust
                      </DropdownMenuLabel>
                      <DropdownMenuItem onClick={openPartialPayment}>
                        Partial Payment…
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => openRefundDialog(false)}>
                        Refunded…
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => openRefundDialog(true)}>
                        Partial Refund…
                      </DropdownMenuItem>
                    </DropdownMenuGroup>
                    <DropdownMenuSeparator />
                    <DropdownMenuGroup>
                      <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
                        Reset
                      </DropdownMenuLabel>
                      <DropdownMenuItem onClick={askMarkPaymentDue}>Payment Due…</DropdownMenuItem>
                    </DropdownMenuGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}

              {/* MYK9-1968: no figure while the payment record is not loaded. */}
              {amountUnknown ? (
                <span className="text-sm font-medium text-warning">{AMOUNT_NOT_AVAILABLE}</span>
              ) : (
                <span className="text-sm font-medium">${totalDollars.toFixed(2)}</span>
              )}

              {isPartiallyPaid && (
                <span className="text-xs text-muted-foreground">
                  (${paidDollars.toFixed(2)} paid · ${remainingDollars.toFixed(2)} due)
                </span>
              )}
              {!amountUnknown &&
                paidDollars > 0 &&
                !isPartiallyPaid &&
                group.paymentStatus === PaymentStatus.PENDING && (
                  <span className="text-xs text-warning font-medium">
                    ${paidDollars.toFixed(2)} on account
                  </span>
                )}

              {group.refundAmount != null && (
                <span className="text-xs text-info font-medium">
                  ${group.refundAmount.toFixed(2)} refunded
                  {group.refundedAt && (
                    <span className="text-muted-foreground font-normal ml-1">
                      ({formatRelativeTime(new Date(group.refundedAt))})
                    </span>
                  )}
                </span>
              )}
            </div>
          </div>
        </div>
        <EntryFormClassRefunds entries={group.entries} />
      </CardHeader>

      <EnrollmentCommunicationSection
        lastDecisionEmailedAt={latestDecisionEmailedAt(
          lastDecisionEmailedAt,
          group.entries.map(entry => entry.id),
          lifecycleDecisionEmailStatusMap
        )}
        canSendDecisionEmail={Boolean(onSendDecisionEmail && enrollmentId)}
        onEmail={email.openDialog}
        showId={group.entries[0]?.showId}
        recipients={emailRecipients}
        registrationId={group.entries[0]?.registrationId}
        resend={
          onResendEmail && group.entries[0]?.registrationId
            ? {
                registrationId: group.entries[0].registrationId,
                onResend: onResendEmail,
                disabled: isResendDisabled?.(group.entries[0].registrationId) === true,
              }
            : undefined
        }
      />

      <EnrollmentFullPaymentDialog
        state={fullDialog}
        onChange={setFullDialog}
        balanceDollars={fullPaymentDollars}
        amountUnknown={amountUnknown}
        todayInShowZone={today}
        saveStatus={fullSaveStatus}
        onClose={() => setFullDialog(EMPTY_FULL_PAYMENT_DIALOG)}
        onConfirm={confirmFullPayment}
      />

      <EnrollmentPartialPaymentDialog
        state={partialDialog}
        onChange={setPartialDialog}
        totalDollars={totalDollars}
        paidDollars={paidDollars}
        amountUnknown={amountUnknown}
        todayInShowZone={today}
        saveStatus={partialSaveStatus}
        onClose={() => setPartialDialog(EMPTY_PARTIAL_DIALOG)}
        onConfirm={confirmPartialPayment}
      />

      <EnrollmentRefundDialog
        state={refundDialog}
        onChange={setRefundDialog}
        refundableDollars={refundableDollars}
        amountUnknown={amountUnknown}
        saveStatus={refundSave.status}
        onClose={() => setRefundDialog(EMPTY_REFUND_DIALOG)}
        onConfirm={confirmRefund}
      />

      <EnrollmentLedgerConfirmDialog
        state={ledgerConfirm}
        onClose={closeLedgerConfirm}
        onConfirm={confirmLedgerChange}
      />

      <EnrollmentEmailDialog
        open={email.open}
        onOpenChange={open => {
          if (!email.isSending) email.setOpen(open);
        }}
        isSending={email.isSending}
        ownerName={joinNames(reachableNames) || undefined}
        oneEmailEach={reachable.length > 1}
        message={email.message}
        onMessageChange={email.setMessage}
        onCancel={() => email.setOpen(false)}
        onSend={async () => {
          if (!onSendDecisionEmail || !enrollmentId) return;
          email.setIsSending(true);
          // MYK9-1968: never email a due built from entry fees.
          const amountDue = amountUnknown ? 0 : Math.max(0, remainingDollars);
          await onSendDecisionEmail(
            enrollmentId,
            email.message.trim() || undefined,
            amountDue > 0 ? amountDue : undefined
          );
          email.setIsSending(false);
          email.setOpen(false);
        }}
      />
    </Card>
  );
};

export default EnrollmentCard;
