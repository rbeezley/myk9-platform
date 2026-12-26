import { Link } from 'react-router-dom';
import { getEntryManagementHref } from '@/features/entry-operations/entryAttentionRoutes';
import { SavedLine } from './DeskPaymentLines';
import { describeDeskPayment } from './describeDeskPayment';
import { useShowDeskPaymentsOnDevice } from './useDeskPaymentsOnDevice';
import { isSendingOnItsOwn } from './deskPaymentState';

export const SHOW_DESK_PAYMENTS_ANCHOR = 'payments-on-this-device';

function countPayments(count: number): string {
  return count === 1 ? '1 payment' : `${count} payments`;
}

/**
 * MYK9-2480: every cash and check payment for this show that this device holds and the server has
 * not confirmed, on the close-out step, with the same actions as its form's line (Try again,
 * Check again, Remove). Read from the device alone, so it shows even when the show's schedule or
 * entries cannot load, and a payment whose form is gone is still reachable here.
 */
export function ShowDeskPaymentsOnDevice({
  showId,
  payerByForm,
}: {
  showId: string;
  /** Payer names by entry form, when the show's entries have loaded. */
  payerByForm?: ReadonlyMap<string, string> | undefined;
}) {
  const device = useShowDeskPaymentsOnDevice(showId);
  const { status, mine, othersCount, confirmed, dismissConfirmed, refusalChecks, recheckRefusal } =
    device;
  if (status === 'loading') return null;
  const unverified = confirmed.filter(payment => payment.check === 'unknown');
  if (status === 'ready' && mine.length === 0 && othersCount === 0 && unverified.length === 0) {
    return null;
  }

  const waiting = mine.filter(isSendingOnItsOwn).length;
  const notSending = mine.length - waiting;
  const summary = [
    waiting > 0 ? `${countPayments(waiting)} waiting to send` : null,
    notSending > 0 ? `${countPayments(notSending)} not sending` : null,
  ].filter(Boolean);

  return (
    <section
      id={SHOW_DESK_PAYMENTS_ANCHOR}
      className="rounded-md border border-warning bg-card p-4"
      aria-labelledby="show-desk-payments-title"
      data-testid="show-desk-payments-on-device"
    >
      <h3 id="show-desk-payments-title" className="text-base font-semibold">
        Payments saved on this device
      </h3>
      {status === 'unknown' ? (
        <p className="mt-1 text-sm text-warning" data-testid="desk-payments-unreadable">
          Payments saved on this device could not be read. Restart the app before you close the
          show.
        </p>
      ) : (
        <>
          <p className="mt-1 text-sm text-muted-foreground">
            {summary.length > 0 ? `${summary.join(', ')}. ` : ''}
            Until myK9Show confirms them, the payment totals may not include them. Do not record
            them again, and keep this device until they are confirmed.
          </p>
          <ul className="mt-3 space-y-3 text-sm">
            {mine.map(payment => (
              <SavedLine
                key={payment.mutationId}
                payment={payment}
                refusalCheck={refusalChecks[payment.mutationId]}
                onRecheck={() => recheckRefusal(payment)}
                heading={
                  payment.enrollmentId
                    ? (payerByForm?.get(payment.enrollmentId) ?? 'Entry form')
                    : 'Late entry saved on this device'
                }
              >
                <div>
                  <Link
                    to={getEntryManagementHref(
                      payment.enrollmentId
                        ? { showId, registrationId: payment.enrollmentId }
                        : { showId, ...(payment.entryId ? { entryId: payment.entryId } : {}) }
                    )}
                    className="inline-flex min-h-11 items-center font-medium text-primary underline underline-offset-4"
                  >
                    Open the entry form
                  </Link>
                </div>
              </SavedLine>
            ))}
            {unverified.map(payment => (
              <li key={payment.clientPaymentId} data-testid="desk-payment-unverified">
                {describeDeskPayment(payment)} No longer saved on this device. Check the form&apos;s
                payments before recording it again.{' '}
                <button
                  type="button"
                  className="font-medium underline underline-offset-4"
                  onClick={() => dismissConfirmed(payment.clientPaymentId)}
                >
                  Hide
                </button>
              </li>
            ))}
            {othersCount > 0 && (
              <li data-testid="desk-payment-others">
                {othersCount === 1
                  ? '1 payment saved on this device by another account is not confirmed yet. That account needs to sign in on this device to send it.'
                  : `${othersCount} payments saved on this device by another account are not confirmed yet. That account needs to sign in on this device to send them.`}
              </li>
            )}
          </ul>
        </>
      )}
    </section>
  );
}
