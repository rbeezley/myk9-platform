import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { STEP_UP_REQUIRED_CODE } from '@/features/step-up/stepUpFetch';
import {
  ensureRecentReauth,
  stepUpAuthHeaders,
  useStepUpPromptPending,
  type RecentReauth,
} from '@/features/step-up/ensureRecentReauth';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Textarea } from '@/components/ui/textarea';
import { supabase } from '@/lib/supabase';
import { ensureError } from '@myk9/core';
import { logger } from '@/services/LoggingService';
import { useWithdrawalRefundSuggestion } from '@/features/payments/useWithdrawalRefundSuggestion';
import type { WithdrawalPolicy } from '@/features/payments/withdrawalPolicy';
import { formatCutoff } from '@/features/payments/formatWithdrawalPolicy';
import { notesDescribeRefundTerms } from '@/features/payments/withdrawalPolicyTerms';
import { WithdrawalPolicyDisclosure } from '@/features/payments/WithdrawalPolicyDisclosure';
import type { EntryManagementEntry } from '@/types/entry-management-types';

// Server validation is authoritative; these map its error codes to language a
// secretary can act on.
const ERROR_MESSAGES: Record<string, string> = {
  [STEP_UP_REQUIRED_CODE]: 'No refund was issued. Confirm your identity to continue.',
  payout_already_sent:
    'The club has already been paid for this show, so this refund can’t be issued here. The refund is the club’s to pay the exhibitor directly.',
  payout_in_progress: 'A payout to the club is in flight. Try again after it completes.',
  not_refundable: 'This entry has no refundable payment (it may already be refunded).',
  not_online_payment: 'This entry wasn’t paid online. Refund it the way it was paid.',
  missing_payment_intent: 'This entry predates online payments and can’t be refunded online.',
  amount_exceeds_fee: 'The refund can’t exceed the entry fee.',
  invalid_amount: 'Enter a refund amount greater than zero.',
  policy_snapshot_unavailable:
    'The policy recorded at payment is not available. Enter the refund amount manually.',
  policy_snapshot_manual_review:
    'This policy needs manual review. Enter the refund amount before issuing the refund.',
  withdrawn_entry_mismatch:
    'This withdrawal could not be matched to the entry that was paid. Enter the refund amount manually.',
  money_operation_in_progress:
    'Another payout or refund is already running for this show. Try again in a moment.',
  money_lock_failed: 'We could not safely reserve this refund. Try again in a moment.',
  refund_failed: 'The refund could not be completed. Check the entry and try again.',
};

// MYK9-1824: any other failure, including a lost connection. stripe-refund-entry can
// fail AFTER Stripe accepted the refund (the entry stamp fails, or the answer never
// arrives), so this must not say nothing happened. A retry reuses a live Stripe refund
// for the entry instead of making a second one (findReusableRefund).
const REFUND_UNCONFIRMED =
  'We could not confirm the refund. It may already have gone through. Try again: it will not refund the exhibitor twice.';

/**
 * Minimal shape required by RefundEntryDialog — a subset of EntryManagementEntry.
 *
 * `moneyRootEntryId` is what the refund is ISSUED against (MYK9-639). On a
 * moved-up dog the run and the money are different rows: the destination is
 * created money-neutral and the Stripe intent stays on the source, so posting
 * `id` here would send `stripe-refund-entry` a row with no intent and earn a
 * 422 — while this dialog, reading the ROOTED figures off the same row, showed a
 * plausible full-refund amount. The mapper stamps it on every row; equal to
 * `id` for everything that was never moved.
 */
export type RefundableEntry = Pick<
  EntryManagementEntry,
  'id' | 'totalFee' | 'dogName' | 'moneyRootEntryId'
> &
  // MYK9-1976: the show, so the dialog can print the club's policy text beside the amount.
  Partial<Pick<EntryManagementEntry, 'showId'>>;

function describeManualPolicy(policy: WithdrawalPolicy | null): string {
  if (!policy) return '';
  const validCutoff =
    policy.cutoffDate === null ||
    (typeof policy.cutoffDate === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(policy.cutoffDate) &&
      (() => {
        const date = new Date(`${policy.cutoffDate}T00:00:00Z`);
        return (
          !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === policy.cutoffDate
        );
      })());
  if (
    !validCutoff ||
    (policy.retentionType !== 'flat' && policy.retentionType !== 'percent') ||
    (policy.retentionValue !== null &&
      (typeof policy.retentionValue !== 'number' ||
        !Number.isFinite(policy.retentionValue) ||
        policy.retentionValue < 0 ||
        (policy.retentionType === 'flat'
          ? !Number.isInteger(policy.retentionValue)
          : !Number.isInteger(policy.retentionValue) || policy.retentionValue > 100))) ||
    (policy.retentionDeclared !== undefined && typeof policy.retentionDeclared !== 'boolean') ||
    (policy.retentionDeclared === false &&
      policy.retentionValue !== null &&
      policy.retentionValue !== 0) ||
    (policy.notes !== null && typeof policy.notes !== 'string')
  ) {
    return 'Recorded policy details are malformed; verify the refund manually.';
  }

  const notes = policy.notes?.trim() ?? '';
  const notesNeedReview = notesDescribeRefundTerms(notes);
  const details = [
    policy.cutoffDate && !notesNeedReview
      ? `Full refund through ${formatCutoff(policy.cutoffDate)}.`
      : null,
    notesNeedReview
      ? 'The policy notes include additional refund terms and need manual review.'
      : policy.retentionValue == null ||
          (policy.retentionValue === 0 && policy.retentionDeclared !== true)
        ? 'The after-cutoff retention needs manual review.'
        : policy.cutoffDate
          ? `Declared after-cutoff retention: ${
              policy.retentionType === 'percent'
                ? `${policy.retentionValue}%`
                : `$${(policy.retentionValue / 100).toFixed(2)}`
            } kept.`
          : null,
    notes ? `Policy notes: ${notes}` : null,
  ].filter((detail): detail is string => detail !== null);

  return details.join(' ');
}

interface RefundEntryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entry: RefundableEntry | null;
  /** Called after a successful refund so the host can reload entries. */
  onRefunded: () => void;
}

export function RefundEntryDialog({
  open,
  onOpenChange,
  entry,
  onRefunded,
}: RefundEntryDialogProps) {
  const [mode, setMode] = useState<'full' | 'partial'>('full');
  const [partialAmount, setPartialAmount] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmingIdentity, setConfirmingIdentity] = useState(false);
  const stepUpPromptPending = useStepUpPromptPending();
  const inFlightRef = useRef(false);

  const fee = entry?.totalFee ?? 0;
  const feeCents = Math.round(fee * 100);

  // Suggested refund from the policy snapshotted at payment (Phase 3b) — advisory.
  // The snapshot lives on the row that holds the payment, the same row the
  // refund is issued against; a moved-up destination's snapshot is NULL (MYK9-2348).
  // The withdrawal is stamped on the row the secretary opened (MYK9-2441).
  const { data: suggestion, isLoading: suggestionLoading } = useWithdrawalRefundSuggestion(
    entry?.moneyRootEntryId ?? entry?.id,
    feeCents,
    open,
    entry?.id
  );
  const prefilledRef = useRef(false);

  // Pre-fill the suggested amount once per open. Manual-review policies start
  // with an empty partial amount so the secretary must make the decision.
  useEffect(() => {
    if (!open) {
      prefilledRef.current = false;
      return;
    }
    if (prefilledRef.current || !suggestion) return;
    if (suggestion.requiresManual) {
      setMode('partial');
      prefilledRef.current = true;
      return;
    }
    prefilledRef.current = true;
    if (suggestion.refundCents < feeCents) {
      setMode('partial');
      setPartialAmount((suggestion.refundCents / 100).toFixed(2));
    }
  }, [open, suggestion, feeCents]);

  const policyMessage = suggestionLoading
    ? 'Checking the withdrawal policy…'
    : !suggestion
      ? 'Withdrawal policy could not be verified. Enter a partial refund amount manually.'
      : suggestion.requiresManual
        ? `Withdrawal policy: this policy needs your judgment. Set the refund amount below before issuing it.${
            describeManualPolicy(suggestion.policy)
              ? ` Recorded policy: ${describeManualPolicy(suggestion.policy)}`
              : ''
          }`
        : suggestion.reason === 'after_cutoff'
          ? `Withdrawal policy: past the refund cutoff. $${(suggestion.retainedCents / 100).toFixed(2)} is retained. Suggested refund $${(suggestion.refundCents / 100).toFixed(2)} (override below if needed).`
          : 'Withdrawal policy: within the full-refund window. Full refund suggested.';

  const snapshotSuggestedAmount =
    suggestion?.hasPolicy && !suggestion.requiresManual && suggestion.refundCents < feeCents
      ? (suggestion.refundCents / 100).toFixed(2)
      : null;
  const requiresManualAmount = !suggestion || suggestion.requiresManual;
  const manualAmountValid =
    !requiresManualAmount ||
    (mode === 'full' &&
      suggestion?.requiresManual === true &&
      suggestion.hasPolicy &&
      suggestion.policy !== null) ||
    (mode === 'partial' &&
      Number.isFinite(Number(partialAmount)) &&
      Number(partialAmount) > 0 &&
      Number(partialAmount) <= fee);
  const fullRefundBlocked = mode === 'full' && !suggestionLoading && !manualAmountValid;

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setMode('full');
      setPartialAmount('');
      setNotes('');
      setError(null);
    }
    onOpenChange(nextOpen);
  };

  const handleRefund = async () => {
    if (!entry || inFlightRef.current) return;

    const usePolicySnapshot =
      mode === 'partial' &&
      snapshotSuggestedAmount !== null &&
      partialAmount === snapshotSuggestedAmount;

    let amountCents: number | undefined;
    if (mode === 'full' && suggestion?.requiresManual && suggestion.policy !== null) {
      amountCents = feeCents;
    }
    if (mode === 'partial') {
      if (!usePolicySnapshot) {
        const dollars = Number(partialAmount);
        if (!Number.isFinite(dollars) || dollars <= 0) {
          setError(ERROR_MESSAGES.invalid_amount);
          return;
        }
        if (dollars > fee) {
          setError(ERROR_MESSAGES.amount_exceeds_fee);
          return;
        }
        amountCents = Math.round(dollars * 100);
      }
    }

    inFlightRef.current = true;
    setError(null);

    // MYK9-2682: the password check comes first, while the button is still idle. Without
    // it the server refuses, the prompt opens from inside the request, and the button sits
    // on "Refunding…" until the person answers it.
    setConfirmingIdentity(true);
    let reauth: RecentReauth = { confirmed: false };
    try {
      reauth = await ensureRecentReauth();
    } catch (err) {
      logger.error('Refund step-up check failed', 'secretary', {}, ensureError(err));
    } finally {
      setConfirmingIdentity(false);
    }
    if (!reauth.confirmed) {
      inFlightRef.current = false;
      setError(ERROR_MESSAGES[STEP_UP_REQUIRED_CODE]);
      return;
    }

    setSubmitting(true);
    try {
      const { data, error: invokeError } = await supabase.functions.invoke('stripe-refund-entry', {
        body: {
          // The row that HOLDS the payment, not the row that holds the run.
          entry_id: entry.moneyRootEntryId ?? entry.id,
          amount_cents: amountCents,
          notes: notes.trim() || undefined,
          ...(usePolicySnapshot ? { use_policy_snapshot: true } : {}),
          // MYK9-2441: the row whose withdrawal judged the suggestion; the server
          // checks it descends from entry_id before reading its withdrawn_at.
          ...(usePolicySnapshot && entry.moneyRootEntryId && entry.moneyRootEntryId !== entry.id
            ? { withdrawn_entry_id: entry.id }
            : {}),
        },
        // Sent as the account that just confirmed, never whoever is signed in by now.
        ...stepUpAuthHeaders(reauth.accessToken),
      });

      if (invokeError) {
        // Edge functions return validation codes in the response body; the
        // supabase client surfaces non-2xx as FunctionsHttpError with context.
        let code: string | undefined;
        const context = (invokeError as { context?: Response }).context;
        if (context) {
          try {
            code = (await context.json())?.error;
          } catch {
            // fall through to generic message
          }
        }
        const known = ERROR_MESSAGES[code ?? ''];
        if (!known) {
          logger.error('Entry refund failed', 'secretary', { code }, invokeError);
        }
        setError(known ?? REFUND_UNCONFIRMED);
        return;
      }

      const refundedDollars = ((data?.amount_cents ?? 0) / 100).toFixed(2);
      toast.success(`Refunded $${refundedDollars} to the exhibitor's card.`);
      handleOpenChange(false);
      onRefunded();
    } catch (err) {
      logger.error('Entry refund failed', 'secretary', {}, ensureError(err));
      setError(REFUND_UNCONFIRMED);
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Refund entry payment</DialogTitle>
          <DialogDescription>
            {entry
              ? `${entry.dogName ?? 'This entry'}: $${fee.toFixed(2)} paid online. The service fee is not refunded. Refunds can only be issued once per entry.`
              : ''}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {policyMessage && (
            <p className="rounded-md border bg-muted/40 p-2 text-xs text-muted-foreground">
              {policyMessage}
            </p>
          )}

          {/* The words the exhibitor read. The amount above follows the recorded fields. */}
          <WithdrawalPolicyDisclosure
            showId={entry?.showId}
            heading="The club’s refund and withdrawal policy"
            className="max-h-40 overflow-y-auto rounded-md border p-2"
          />

          <RadioGroup
            value={mode}
            onValueChange={value => {
              prefilledRef.current = true;
              setMode(value as 'full' | 'partial');
            }}
          >
            <div className="flex items-center space-x-2">
              <RadioGroupItem value="full" id="refund-full" />
              <Label htmlFor="refund-full">Full refund: ${fee.toFixed(2)}</Label>
            </div>
            {fullRefundBlocked && (
              // MYK9-2683: copy only. Says why Issue refund stays off on Full refund; when Full is
              // allowed is unchanged (`manualAmountValid`).
              <p id="refund-full-blocked" className="pl-6 text-xs text-muted-foreground">
                {suggestion
                  ? 'Full refund needs a withdrawal policy recorded at payment, and none was. Choose Partial amount and enter the amount.'
                  : 'Full refund needs the withdrawal policy, which could not be checked. Choose Partial amount and enter the amount.'}
              </p>
            )}
            <div className="flex items-center space-x-2">
              <RadioGroupItem value="partial" id="refund-partial" />
              <Label htmlFor="refund-partial">Partial amount</Label>
            </div>
          </RadioGroup>

          {mode === 'partial' && (
            <div className="space-y-1">
              <Label htmlFor="refund-amount">Amount (max ${fee.toFixed(2)})</Label>
              <Input
                id="refund-amount"
                type="number"
                min="0.01"
                max={fee}
                step="0.01"
                value={partialAmount}
                onChange={e => setPartialAmount(e.target.value)}
                placeholder="0.00"
              />
            </div>
          )}

          <div className="space-y-1">
            <Label htmlFor="refund-notes">Notes (optional)</Label>
            <Textarea
              id="refund-notes"
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder="Reason or reference for the club's records"
              rows={2}
            />
          </div>

          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => handleOpenChange(false)}
            disabled={submitting || confirmingIdentity}
          >
            Cancel
          </Button>
          <Button
            onClick={handleRefund}
            disabled={submitting || confirmingIdentity || suggestionLoading || !manualAmountValid}
            aria-describedby={fullRefundBlocked ? 'refund-full-blocked' : undefined}
          >
            {/* Never "Refunding…" while the password prompt is up (MYK9-2682). */}
            {confirmingIdentity || (submitting && stepUpPromptPending)
              ? 'Confirming it is you…'
              : submitting
                ? 'Refunding…'
                : 'Issue refund'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
