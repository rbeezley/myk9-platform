import React from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { LedgerNotSavedNote } from './LedgerNotSavedNote';
import type { LedgerSaveStatus } from './useLedgerDialogSave';
import { AMOUNT_NOT_AVAILABLE, balanceAfterPayment, type PartialDialog } from './enrollmentPayment';
import { ReceivedOnField } from './EnrollmentFullPaymentDialog';
import { formatFeeDollars } from '@/features/_shared/juniorFeeLimit';
import type { LedgerMethod } from '@/features/payments/showPaymentLedger';

interface EnrollmentPartialPaymentDialogProps {
  state: PartialDialog;
  onChange: (next: PartialDialog) => void;
  totalDollars: number;
  paidDollars: number;
  /** MYK9-1968: the payment record is not loaded, so no total, paid or balance is quoted. */
  amountUnknown?: boolean | undefined;
  todayInShowZone: string;
  /** MYK9-2156: the ledger write's state; confirm is disabled while it is pending. */
  saveStatus?: LedgerSaveStatus | undefined;
  /**
   * MYK9-2479: set while this device holds an unconfirmed payment for the form, or cannot read
   * them. The balance shown then may not include that money, so no projection is offered.
   */
  deskNote?: string | null | undefined;
  onClose: () => void;
  onConfirm: () => void;
}

const METHOD_WORD: Record<LedgerMethod, string> = { cash: 'cash', check: 'check' };

/**
 * Controlled dialog for recording part of a form's payment. State and the payment write live in
 * the parent; this shell owns only the presentation.
 *
 * MYK9-677: the amount is THIS payment, added to what was previously paid.
 * MYK9-3189 (S3): it leads with what is still due (not the form's original total), asks how the
 * money arrived with no method chosen in advance, says when the amount is more than is due, and
 * the button repeats the amount and method so the secretary confirms exactly what is recorded.
 */
export const EnrollmentPartialPaymentDialog: React.FC<EnrollmentPartialPaymentDialogProps> = ({
  state,
  onChange,
  totalDollars,
  paidDollars,
  amountUnknown = false,
  todayInShowZone,
  saveStatus = 'idle',
  deskNote = null,
  onClose,
  onConfirm,
}) => {
  // MYK9-2479: until the payment is saved on this device, the dialog cannot be closed or changed.
  const saving = saveStatus === 'saving';
  const dateInFuture = Boolean(state.receivedOn) && state.receivedOn > todayInShowZone;
  const dueDollars = Math.max(0, totalDollars - paidDollars);
  const amount = parseFloat(state.amountPaid);
  const amountValid = Boolean(state.amountPaid) && !isNaN(amount) && amount > 0;
  const overBy =
    amountValid && !amountUnknown && Math.round(amount * 100) > Math.round(dueDollars * 100)
      ? amount - dueDollars
      : 0;
  const confirmLabel =
    amountValid && state.method
      ? `Record ${formatFeeDollars(amount)} ${METHOD_WORD[state.method]} payment`
      : 'Record payment';

  return (
    <Dialog open={state.open} onOpenChange={next => !next && !saving && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Record part payment</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 py-2">
          {amountUnknown ? (
            <p className="text-sm text-muted-foreground">
              Still due: <span className="font-medium text-foreground">{AMOUNT_NOT_AVAILABLE}</span>
            </p>
          ) : (
            <div data-testid="partial-payment-balance">
              <p className="text-base font-semibold">Still due {formatFeeDollars(dueDollars)}</p>
              <p className="text-sm text-muted-foreground">
                Total {formatFeeDollars(totalDollars)} · Paid so far {formatFeeDollars(paidDollars)}
              </p>
            </div>
          )}
          {deskNote && (
            <p className="text-sm font-medium text-warning" data-testid="partial-payment-desk-note">
              {deskNote}
            </p>
          )}

          <fieldset disabled={saving} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="partial-payment-amount">Amount received now ($)</Label>
              <Input
                id="partial-payment-amount"
                type="number"
                min="0.01"
                step="0.01"
                inputMode="decimal"
                placeholder="Amount of this payment ($)"
                value={state.amountPaid}
                onChange={e => onChange({ ...state, amountPaid: e.target.value })}
                autoFocus
              />
            </div>

            <fieldset className="space-y-1.5">
              <legend className="text-sm font-medium">How did the payment arrive?</legend>
              <div className="flex gap-2">
                {(['cash', 'check'] as const).map(method => (
                  <Button
                    key={method}
                    type="button"
                    variant={state.method === method ? 'default' : 'outline'}
                    size="sm"
                    className="min-h-11 flex-1"
                    aria-pressed={state.method === method}
                    onClick={() => onChange({ ...state, method })}
                  >
                    {method === 'cash' ? 'Cash' : 'Check'}
                  </Button>
                ))}
              </div>
            </fieldset>

            {state.method === 'check' && (
              <Input
                aria-label="Check number (optional)"
                placeholder="Check number (optional)"
                value={state.checkNumber}
                onChange={e => onChange({ ...state, checkNumber: e.target.value })}
              />
            )}

            <ReceivedOnField
              id="partial-payment-received-on"
              value={state.receivedOn}
              max={todayInShowZone}
              onChange={receivedOn => onChange({ ...state, receivedOn })}
            />
          </fieldset>
          {dateInFuture && (
            <p className="text-sm font-medium text-warning">
              The received date cannot be after today.
            </p>
          )}

          {!amountValid ? (
            <p className="text-xs text-muted-foreground">
              Enter a payment amount greater than $0 to record this payment.
            </p>
          ) : amountUnknown || deskNote ? (
            <p className="text-xs text-muted-foreground">
              {deskNote
                ? 'The balance after this payment is not known yet.'
                : 'The payment record has not loaded, so the balance after this payment is not known.'}
            </p>
          ) : overBy > 0 ? (
            <p className="text-sm font-medium text-warning" data-testid="partial-payment-excess">
              This is {formatFeeDollars(overBy)} more than the {formatFeeDollars(dueDollars)} still
              due. Check the amount before you record it.
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">
              {Math.round(amount * 100) === Math.round(dueDollars * 100)
                ? 'Covers the full balance. This will mark the entry form paid.'
                : `Still due after this payment: ${formatFeeDollars(balanceAfterPayment(totalDollars, paidDollars, amount))}`}
            </p>
          )}
          {amountValid && !state.method && (
            <p className="text-xs text-muted-foreground">Choose cash or check to continue.</p>
          )}
          <LedgerNotSavedNote status={saveStatus} />
        </div>
        {/* MYK9-3640: the confirm label can be long, so the buttons wrap instead of pushing
            Cancel out of the dialog. */}
        <DialogFooter className="sm:flex-wrap sm:gap-y-2">
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            onClick={onConfirm}
            disabled={!amountValid || !state.method || !state.receivedOn || dateInFuture || saving}
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default EnrollmentPartialPaymentDialog;
