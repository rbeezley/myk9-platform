// One night of the Stripe reconciliation (MYK9-1957). Deno-free: index.ts wires the Stripe
// reader, the app store and alertAdmin in; the tests drive it with stubs.
//
// Money-safety: this run reads Stripe and the money tables. It writes only its own result
// (record_stripe_reconciliation_result), one operator alert per difference and one summary
// email for the night's new differences (MYK9-2850). It creates no
// refund, transfer or payout and corrects nothing: a person reads the alert and decides.
import type { AlertPageOptions, InsertOutcome } from '../_shared/alertAdminCore.ts';
import { compareLedgers } from './compare.ts';
import {
  differenceAlert,
  differenceDigest,
  runFailureAlert,
  type DigestEntry,
} from './reconcileAlerts.ts';
import type { AppStore } from './appStore.ts';
import type { StripeReader } from './stripeReader.ts';
import type { ReconcileCounts, ReconcileInput } from './reconcileTypes.ts';

export const MONITOR_SLUG = 'cron-stripe-reconcile';
export const ALERT_SOURCE = 'cron-stripe-reconcile';
export const WINDOW_DAYS = 7;
export const REVERSAL_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;
/** The result keeps the first keys only; every difference has its own alert. */
const MAX_KEYS_IN_RESULT = 50;

export type ReconcileStatus = 'ok' | 'warn' | 'fail';

export interface ReconcileResult extends Record<string, unknown> {
  status: ReconcileStatus;
  mode: 'live' | 'test' | 'unknown';
  checked_at: string;
  window_start: string;
  cutover_at: string | null;
  counts: ReconcileCounts;
  differences: number;
  difference_keys: string[];
  /**
   * Refund ids to re-read next night. Null when this run could not read the previous
   * result: record_stripe_reconciliation_result then keeps the stored ids.
   */
  unresolved_refund_ids: string[] | null;
  /** Alerts this run raised whose operator_alerts row was not saved (a dedupe hit is saved). */
  alerts_not_saved: number;
  error: string | null;
}

export type ReconcileAlert = (
  subject: string,
  html: string,
  options: {
    source: string;
    severity: 'error';
    dedupeKey: string;
    detail: Record<string, unknown>;
  } & ({ skipEmailOnDuplicate: true } | { skipEmail: true }) &
    AlertPageOptions
) => Promise<{ insertOutcome: InsertOutcome }>;

/** One operator email with no alert row (alertAdmin's sendAlertEmail). May throw. */
export type ReconcileEmail = (subject: string, html: string) => Promise<{ sent: boolean }>;

export interface ReconcileDeps {
  /** Null when STRIPE_SECRET_KEY is missing or not a live or test key. */
  stripe: StripeReader | null;
  mode: 'live' | 'test' | 'unknown';
  store: Pick<
    AppStore,
    | 'readSettings'
    | 'readStatus'
    | 'saveResult'
    | 'ordersTouchedSince'
    | 'ordersByIntent'
    | 'refundRequestsByIntent'
    | 'ledgerTouchedSince'
    | 'ledgerByRefund'
    | 'attemptsTouchedOrPending'
    | 'attemptsByRefund'
    | 'payoutsTouchedSince'
    | 'payoutsCompletedSince'
    | 'payoutsByTransfer'
    | 'alertedDisputeIds'
  >;
  alert: ReconcileAlert;
  email: ReconcileEmail;
  /** Records that the night's urgent alert was emailed (MYK9-3816). */
  markEmailed: (dedupeKey: string) => Promise<void>;
  now: Date;
  logger?: Pick<Console, 'log' | 'error'>;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const without = (ids: Iterable<string>, known: Set<string>) =>
  [...new Set(ids)].filter(id => !known.has(id));

function mergeById<T>(lists: T[][], key: (row: T) => string): T[] {
  const byId = new Map<string, T>();
  for (const list of lists) for (const row of list) byId.set(key(row), row);
  return [...byId.values()];
}

function carriedRefundIds(result: Record<string, unknown> | null | undefined): string[] {
  const ids = result?.unresolved_refund_ids;
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
}

/** Read every candidate and its counterpart by id. Throws on any read failure. */
async function gather(
  stripe: StripeReader,
  store: ReconcileDeps['store'],
  opts: { windowStart: string; stripeSince: string; reversalSince: string; carried: string[] }
): Promise<Omit<ReconcileInput, 'cutoverAt'>> {
  const since = Math.floor(Date.parse(opts.stripeSince) / 1000);

  // Charges: succeeded entry charges in the window, and orders touched in it.
  const listedCharges = await stripe.listCharges(since);
  const listedChargeIds = new Set(listedCharges.map(c => c.id));
  const eligibleIds = listedCharges
    .filter(c => c.entryCharge && c.status === 'succeeded')
    .map(c => c.id);
  const ordersWindow = await store.ordersTouchedSince(opts.windowStart);
  const orders = mergeById([ordersWindow, await store.ordersByIntent(eligibleIds)], o => o.id);
  const orderIntents = new Set(
    orders.map(o => o.paymentIntentId).filter((id): id is string => !!id)
  );
  const fetchedCharges = await stripe.charges(without(orderIntents, listedChargeIds));
  const refundRequests = await store.refundRequestsByIntent(
    eligibleIds.filter(id => !orderIntents.has(id))
  );

  // Refunds: Stripe's in the window, the app's touched in it or still in flight, and the
  // ones an earlier night left unresolved, whatever their age.
  const listedRefunds = await stripe.listRefunds(since);
  const listedRefundIds = new Set(listedRefunds.map(r => r.id));
  const lookupIds = [...listedRefundIds, ...opts.carried];
  const orderRefunds = mergeById(
    [await store.ledgerTouchedSince(opts.windowStart), await store.ledgerByRefund(lookupIds)],
    r => r.stripeRefundId
  );
  const attempts = mergeById(
    [
      await store.attemptsTouchedOrPending(opts.windowStart),
      await store.attemptsByRefund(lookupIds),
    ],
    a => a.id
  );
  const appRefundIds = [
    ...orderRefunds.map(r => r.stripeRefundId),
    ...attempts.map(a => a.stripeRefundId).filter((id): id is string => !!id),
    ...opts.carried,
  ];
  const fetchedRefunds = await stripe.refunds(without(appRefundIds, listedRefundIds));

  // Transfers: Stripe's in the window, payouts touched in it, and every completed payout
  // of the last 90 days re-read by id so a later reversal is still caught.
  const listedTransfers = await stripe.listTransfers(since);
  const listedTransferIds = new Set(listedTransfers.map(t => t.id));
  const payouts = mergeById(
    [
      await store.payoutsTouchedSince(opts.windowStart),
      await store.payoutsCompletedSince(opts.reversalSince),
      await store.payoutsByTransfer(listedTransferIds),
    ],
    p => p.id
  );
  const payoutTransfers = payouts.map(p => p.stripeTransferId).filter((id): id is string => !!id);
  const fetchedTransfers = await stripe.transfers(without(payoutTransfers, listedTransferIds));

  const disputes = await stripe.listDisputes(since);
  const alertedDisputeIds = await store.alertedDisputeIds(disputes.map(d => d.id));

  return {
    charges: [...listedCharges, ...fetchedCharges.found],
    missingChargeIds: fetchedCharges.missing,
    orders,
    refundRequests,
    refunds: [...listedRefunds, ...fetchedRefunds.found],
    missingRefundIds: fetchedRefunds.missing,
    orderRefunds,
    attempts,
    transfers: [...listedTransfers, ...fetchedTransfers.found],
    missingTransferIds: fetchedTransfers.missing,
    payouts,
    disputes,
    alertedDisputeIds,
  };
}

/**
 * Raise one alert. 'inserted' or 'deduped' (a hit on the open row from an earlier night)
 * mean its operator_alerts row is saved; null means it is not. alertAdmin never throws;
 * it reports a failed insert as insertOutcome 'insert_failed'.
 */
async function raise(
  alert: ReconcileAlert,
  logger: Pick<Console, 'error'>,
  ...args: Parameters<ReconcileAlert>
): Promise<'inserted' | 'deduped' | null> {
  try {
    const { insertOutcome } = await alert(...args);
    if (insertOutcome !== 'insert_failed') return insertOutcome;
    logger.error('Stripe reconciliation alert not saved:', args[2].dedupeKey);
  } catch (error) {
    logger.error('Stripe reconciliation alert threw:', args[2].dedupeKey, message(error));
  }
  return null;
}

/** Run one night and store its result. Never throws; a failure is a `fail` result. */
export async function runReconcile(deps: ReconcileDeps): Promise<ReconcileResult> {
  const logger = deps.logger ?? console;
  const nowMs = deps.now.getTime();
  const windowStart = new Date(nowMs - WINDOW_DAYS * DAY_MS).toISOString();
  let carried: string[] = [];
  let statusRead = false;
  let alertsNotSaved = 0;
  let cutoverAt: string | null = null;
  let result: ReconcileResult;

  try {
    const status = await deps.store.readStatus();
    carried = carriedRefundIds(status?.result);
    statusRead = true;
    if (!deps.stripe || deps.mode === 'unknown') {
      throw new Error('STRIPE_SECRET_KEY is missing or is neither a live nor a test key');
    }
    const settings = await deps.store.readSettings();
    cutoverAt = settings.livemodeSince;
    if (settings.livemode !== (deps.mode === 'live')) {
      throw new Error(
        `the Stripe key is in ${deps.mode} mode but platform_settings.stripe_livemode is ${settings.livemode}`
      );
    }
    const stripeSince =
      cutoverAt && Date.parse(cutoverAt) > Date.parse(windowStart) ? cutoverAt : windowStart;
    const gathered = await gather(deps.stripe, deps.store, {
      windowStart,
      stripeSince,
      reversalSince: new Date(nowMs - REVERSAL_DAYS * DAY_MS).toISOString(),
      carried,
    });
    const outcome = compareLedgers({ ...gathered, cutoverAt });

    // MYK9-1960: a night with new differences pages the phones once. Each difference is
    // marked urgent until one is newly stored; the rest are email and board only, so a
    // first night with many differences does not buzz once per row.
    let paged = false;
    let pagedKey: string | null = null;
    // MYK9-2850: rows are stored without email; the night's new differences share one email.
    // A dedupe hit (open from an earlier night) is not new; a row that failed to save is
    // still emailed, marked as not saved, so the email is its only record.
    const toEmail: DigestEntry[] = [];
    for (const difference of outcome.differences) {
      const { subject, html, dedupeKey, detail } = differenceAlert(difference, deps.mode);
      const base = {
        source: ALERT_SOURCE,
        severity: 'error' as const,
        dedupeKey,
        skipEmail: true as const,
        detail,
      };
      const page = paged ? {} : { urgent: true as const, pageKind: 'money_mismatch' as const };
      const saved = await raise(deps.alert, logger, subject, html, { ...base, ...page });
      if (saved === 'inserted' && !paged) {
        paged = true;
        pagedKey = dedupeKey;
      }
      if (!saved) alertsNotSaved++;
      if (saved !== 'deduped') toEmail.push({ difference, saved: saved === 'inserted' });
    }
    const digest = differenceDigest(toEmail, deps.mode);
    if (digest) {
      try {
        const { sent } = await deps.email(digest.subject, digest.html);
        if (pagedKey && sent) await deps.markEmailed(pagedKey);
      } catch (error) {
        // The rows are on System Health; a failed email is logged, as alertAdmin does.
        logger.error('Stripe reconciliation summary email failed:', message(error));
      }
    }
    result = {
      status: outcome.differences.length > 0 ? 'warn' : 'ok',
      mode: deps.mode,
      checked_at: deps.now.toISOString(),
      window_start: windowStart,
      cutover_at: cutoverAt,
      counts: outcome.counts,
      differences: outcome.differences.length,
      difference_keys: outcome.differences
        .slice(0, MAX_KEYS_IN_RESULT)
        .map(d => `stripe-reconcile-${d.kind}-${d.id}`),
      unresolved_refund_ids: outcome.unresolvedRefundIds,
      alerts_not_saved: alertsNotSaved,
      error: null,
    };
  } catch (error) {
    const reason = message(error);
    logger.error('Stripe reconciliation failed:', reason);
    result = {
      status: 'fail',
      mode: deps.mode,
      checked_at: deps.now.toISOString(),
      window_start: windowStart,
      cutover_at: cutoverAt,
      counts: { charges: 0, refunds: 0, transfers: 0, disputes: 0 },
      differences: 0,
      difference_keys: [],
      // Kept, so a night that could not read Stripe does not drop a pending refund. When
      // the previous result itself could not be read, null tells the RPC to keep what it
      // has stored rather than overwrite it with nothing.
      unresolved_refund_ids: statusRead ? carried : null,
      alerts_not_saved: 0,
      error: reason,
    };
    const { subject, html, dedupeKey } = runFailureAlert(reason, deps.now);
    const saved = await raise(deps.alert, logger, subject, html, {
      source: ALERT_SOURCE,
      severity: 'error',
      dedupeKey,
      skipEmailOnDuplicate: true,
      detail: { error: reason, mode: deps.mode },
    });
    result.alerts_not_saved = saved ? 0 : 1;
  }

  try {
    await deps.store.saveResult(result);
  } catch (error) {
    // The health check reads "did not run" after 26 hours, which is what this looks like.
    logger.error('Stripe reconciliation result not stored:', message(error));
    result = { ...result, status: 'fail', error: result.error ?? message(error) };
  }
  logger.log('Stripe reconciliation:', JSON.stringify({ ...result, difference_keys: undefined }));
  return result;
}
