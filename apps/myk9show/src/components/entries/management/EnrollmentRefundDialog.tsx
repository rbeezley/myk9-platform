import React from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { LedgerNotSavedNote } from './LedgerNotSavedNote';
import type { LedgerSaveStatus } from './useLedgerDialogSave';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  AMOUNT_NOT_AVAILABLE,
  REFUND_METHODS,
  refundOverLimitMessage,
  type RefundDialog,
} from './enrollmentPayment';
import { formatFeeDollars } from '@/features/_shared/juniorFeeLimit';

interface EnrollmentRefundDialogProps {
  state: RefundDialog;
  onChange: (next: RefundDialog) => void;
  /** Desk money held: a desk refund can hand back no more (card money goes back through Stripe). */
  refundableDollars: number;
  /**
   * MYK9-2152: the payment record is not loaded (`formMoneyUnknown`), so the desk money is not
   * known: no figure is quoted or pre-filled and the refund waits for the record.
   */
  amountUnknown?: boolean | undefined;
  /** MYK9-2156: the ledger write's state; confirm is disabled while it is pending. */
  saveStatus?: LedgerSaveStatus | undefined;
  onClose: () => void;
  onConfirm: () => void;
}

/**
 * Controlled dialog for recording money that was ALREADY handed back (full or part) on an
 * enrollment. State and the payment write live in the parent EnrollmentCard; this shell owns only
 * the presentation.
 *
 * MYK9-3189 (S4): it moves no money, and says so; a refund to the card is issued from the entry's
 * "Refund payment" action. (S8): an amount above the desk money shows the limit and keeps what
 * was typed, instead of a Record button that silently does nothing.
 */
export const EnrollmentRefundDialog: React.FC<EnrollmentRefundDialogProps> = ({
  state,
  onChange,
  refundableDollars,
  amountUnknown = false,
  saveStatus = 'idle',
  onClose,
  onConfirm,
}) => {
  const overLimit = amountUnknown ? null : refundOverLimitMessage(state.amount, refundableDollars);
  return (
    <Dialog open={state.open} onOpenChange={next => !next && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>
            {state.isPartial
              ? 'Record part of the money already returned'
              : 'Record money already returned'}
          </DialogTitle>
          <DialogDescription data-testid="refund-moves-no-money">
            This only records money you already gave back. It does not send money. To refund a card
            payment, use Refund payment on the dog&rsquo;s entry instead.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 py-2">
          {amountUnknown ? (
            <>
              <div className="text-sm text-muted-foreground">
                Paid at the desk:{' '}
                <span className="font-medium text-foreground">{AMOUNT_NOT_AVAILABLE}</span>
              </div>
              {/* A refund is capped by the desk money, which is not known here, so it waits rather
                  than take an amount nothing can check. */}
              <p className="text-sm text-muted-foreground" data-testid="refund-amount-unknown-note">
                A refund needs the amount paid, which has not loaded. Record this refund once the
                form&rsquo;s payment record loads.
              </p>
            </>
          ) : (
            <div className="text-sm text-muted-foreground">
              Paid at the desk:{' '}
              <span className="font-medium text-foreground">
                {formatFeeDollars(refundableDollars)}
              </span>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="refund-amount">
              Amount returned ($){' '}
              {!state.isPartial && !amountUnknown && (
                <span className="text-muted-foreground font-normal">(pre-filled from paid)</span>
              )}
            </Label>
            <Input
              id="refund-amount"
              type="number"
              min="0.01"
              step="0.01"
              inputMode="decimal"
              placeholder="Amount ($)"
              value={amountUnknown ? '' : state.amount}
              disabled={amountUnknown}
              aria-invalid={overLimit !== null}
              aria-describedby={overLimit !== null ? 'refund-over-limit' : undefined}
              onChange={e => onChange({ ...state, amount: e.target.value })}
              autoFocus
            />
            {overLimit !== null && (
              <p
                id="refund-over-limit"
                role="alert"
                className="text-sm font-medium text-destructive"
              >
                {overLimit}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="refund-method">How was it returned?</Label>
            <Select
              value={state.method}
              onValueChange={v => onChange({ ...state, method: v as RefundDialog['method'] })}
            >
              <SelectTrigger id="refund-method">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {REFUND_METHODS.map(m => (
                  <SelectItem key={m.value} value={m.value}>
                    {m.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="refund-notes">
              Notes <span className="text-muted-foreground font-normal">(optional)</span>
            </Label>
            <Input
              id="refund-notes"
              placeholder="e.g. check mailed 5/1/2026"
              value={state.notes}
              onChange={e => onChange({ ...state, notes: e.target.value })}
            />
          </div>

          {!amountUnknown && (!state.amount || !(parseFloat(state.amount) > 0)) && (
            <p className="text-xs text-muted-foreground">
              Enter an amount greater than $0 to record it.
            </p>
          )}
          <LedgerNotSavedNote status={saveStatus} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={onConfirm}
            disabled={
              amountUnknown ||
              !state.amount ||
              !(parseFloat(state.amount) > 0) ||
              overLimit !== null ||
              saveStatus === 'saving'
            }
          >
            Record money returned
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default EnrollmentRefundDialog;
