/**
 * How a `record_enrollment_payment` write ended, worded for the person at the desk. Shared by
 * the payment dialogs (useEnrollmentLedgerActions) and the payments kept on this device
 * (MYK9-2479, deskPayments/sendDeskPayment), so both read a refusal the same way.
 */

/** Postgres code of the RPCs' own validation refusals (every RAISE they can reach). */
export const RPC_REFUSAL_CODE = '22023';
/** Postgres insufficient_privilege: raised before either RPC writes anything. */
export const NOT_AUTHORIZED_CODE = '42501';

const LEDGER_NOT_AUTHORIZED = 'You do not have permission to record payments for this entry.';
// Anything else, including a lost connection after the server saved it. A retry
// of the same payment from its dialog carries the same id and is recorded once
// (MYK9-1936); a refund carries no id, so the secretary still checks first.
const LEDGER_UNCONFIRMED =
  "We could not confirm this was saved. Check the entry's payments: if it is not there, try again.";

/**
 * The 22023 refusals the SQL writes for the person at the desk (a date or an
 * amount they typed), matched on the exact RAISE text in
 * `record_enrollment_payment`. The same code also carries technical refusals
 * (unsupported kind, enrollment not found, client_payment_id misuse, a method
 * the form never offers); those are not listed, so they never reach the screen.
 */
const FRIENDLY_REFUSALS: readonly RegExp[] = [
  /^received date .+ is after today \(.+\) on the show's calendar$/,
  /^a payment amount must be greater than zero$/,
  /^invalid payment amount \S+$/,
  /^invalid refund amount \S*$/,
  /^refund \S+ exceeds the \S+ still held \(\S+ paid, \S+ already refunded\)$/,
];

/**
 * MYK9-1936: a retry carried the payment's id with a changed received date or check
 * number, and the first save had landed. Nothing new is written, but the payment IS on
 * the form (as first typed), so this is not "not recorded".
 */
const CHANGED_RETRY_REFUSAL =
  /^client_payment_id \S+ was already saved with a different received date or reference$/;
const LEDGER_CHANGED_RETRY =
  "This payment may already be saved with the earlier date or check number. Check the entry's payments before saving again.";

// Every 22023 is raised before either RPC writes a row, so "not recorded" is
// true here; the cause is on our side, not something the secretary typed.
const LEDGER_REFUSED_TECHNICAL =
  'Payment not recorded. Something went wrong with this request. Restart the app and try again.';

/**
 * MYK9-2156: how a ledger write ended. `failed` is a refusal raised before the
 * RPC writes anything, so nothing was recorded; `unconfirmed` is anything else
 * (a lost connection, a timeout), where the server may have saved it and a
 * retry could record the payment twice. `kept` (MYK9-2479): a cash or check payment that could
 * not reach the server is saved on this device and sends on its own under the same id.
 */
export type LedgerWriteOutcome = 'saved' | 'kept' | 'failed' | 'unconfirmed';

/**
 * MYK9-1824: what the secretary reads when a payment write fails. The RPCs'
 * refusals written for a person keep their reason (MYK9-677, MYK9-773: "says
 * why"); nothing else is shown raw, and the logger keeps the raw error.
 */
export function ledgerFailure(err: unknown): {
  outcome: Exclude<LedgerWriteOutcome, 'saved' | 'kept'>;
  message: string;
} {
  const code =
    typeof err === 'object' && err !== null ? (err as { code?: unknown }).code : undefined;
  if (isChangedRetryRefusal(err)) {
    // The dialog then asks to check the form's payments, never "Not saved".
    return { outcome: 'unconfirmed', message: LEDGER_CHANGED_RETRY };
  }
  if (code === RPC_REFUSAL_CODE && err instanceof Error) {
    return {
      outcome: 'failed',
      message: FRIENDLY_REFUSALS.some(pattern => pattern.test(err.message))
        ? `Payment not recorded: ${err.message}`
        : LEDGER_REFUSED_TECHNICAL,
    };
  }
  if (code === NOT_AUTHORIZED_CODE) return { outcome: 'failed', message: LEDGER_NOT_AUTHORIZED };
  return { outcome: 'unconfirmed', message: LEDGER_UNCONFIRMED };
}

/**
 * MYK9-2479: the server already holds this payment id with another received date or check
 * number. A payment kept on the device never changes, so for one of those it means the id is
 * already on the form.
 */
export function isChangedRetryRefusal(err: unknown): boolean {
  const code =
    typeof err === 'object' && err !== null ? (err as { code?: unknown }).code : undefined;
  return (
    code === RPC_REFUSAL_CODE && err instanceof Error && CHANGED_RETRY_REFUSAL.test(err.message)
  );
}
