// The run's outcome as the operator sees it: a Sentry cron check-in (ok or error) and, for a
// failed night, one operator alert per run date. Same shape as
// cron-waitlist-expiration/cronOutcome.ts.
import type { AlertDeliveryOptions, AlertRowOptions } from '../_shared/alertAdminCore.ts';
import {
  runWithBestEffortCronCheckIn,
  type CronCheckInClient,
} from '../_shared/sentryCronCheckIn.ts';
import { MONITOR_SLUG, type FeeBackfillResults } from './backfillRun.ts';

class FeeBackfillFailure extends Error {
  constructor(readonly results: FeeBackfillResults) {
    super('Stripe fee backfill failed');
  }
}

export type FeeBackfillAlert = (
  subject: string,
  html: string,
  options: AlertRowOptions & AlertDeliveryOptions
) => Promise<unknown>;

/**
 * Stripe could not be read for any order: an outage or a rate limit on the whole batch. One
 * failed lookup among others is retried next night and stays an ok run; Stripe answering
 * "pending" or "not found" is an answer, not a failure.
 */
export function everyLookupFailed(results: FeeBackfillResults): boolean {
  return results.checked > 0 && results.transient === results.checked;
}

function failureAlert(results: FeeBackfillResults | null) {
  if (results?.configError) {
    return {
      title: 'Stripe fee backfill stopped: Stripe rejected the key',
      html:
        '<p>The nightly processing-fee job could not read Stripe, so it stopped. ' +
        'Check STRIPE_SECRET_KEY for cron-stripe-fee-backfill. Orders still missing a ' +
        'fee are retried on the next run.</p>',
    };
  }
  if (results && everyLookupFailed(results)) {
    return {
      title: 'Stripe fee backfill failed: every Stripe lookup failed',
      html:
        `<p>The nightly processing-fee job could not read Stripe for any of the ${results.checked} ` +
        'orders it checked (Stripe down or rate limiting). Orders still missing a fee are ' +
        'retried on the next run. Nothing was charged or refunded.</p>',
    };
  }
  return {
    title: 'Stripe fee backfill failed',
    html:
      '<p>The nightly processing-fee job could not finish its database work. ' +
      'Review the alert details and the function logs. Nothing was charged or refunded.</p>',
  };
}

export async function runMonitoredFeeBackfill(args: {
  client: CronCheckInClient | null;
  work: () => Promise<FeeBackfillResults>;
  alert: FeeBackfillAlert;
  now?: () => Date;
  logger?: Pick<Console, 'warn' | 'error'>;
}): Promise<Response> {
  const now = args.now ?? (() => new Date());
  const logger = args.logger ?? console;
  const runDate = now().toISOString().slice(0, 10);
  const headers = { 'Content-Type': 'application/json' };
  try {
    const results = await runWithBestEffortCronCheckIn(
      args.client,
      MONITOR_SLUG,
      async () => {
        const result = await args.work();
        if (result.configError || result.errors.length || everyLookupFailed(result)) {
          throw new FeeBackfillFailure(result);
        }
        return result;
      },
      { logger }
    );
    return new Response(JSON.stringify({ success: true, results }), { status: 200, headers });
  } catch (error) {
    const results = error instanceof FeeBackfillFailure ? error.results : null;
    const thrown = results ? null : error instanceof Error ? error.message : String(error);
    logger.error('Stripe fee backfill failed:', results?.configError ?? results?.errors ?? thrown);
    const { title, html } = failureAlert(results);
    try {
      await args.alert(title, html, {
        source: MONITOR_SLUG,
        severity: 'error',
        dedupeKey: `stripe-fee-backfill:${runDate}`,
        skipEmailOnDuplicate: true,
        detail: results
          ? { configError: results.configError, errors: results.errors, results }
          : { errors: [thrown] },
      });
    } catch (alertError) {
      logger.warn('Stripe fee backfill alert failed:', alertError);
    }
    const body = results
      ? { success: false, results }
      : { success: false, error: thrown ?? 'Unknown error' };
    return new Response(JSON.stringify(body), { status: 500, headers });
  }
}
