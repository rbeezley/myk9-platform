import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.49.1';
import type { ExpiredWaitlistOffer } from '../_shared/waitlistExpiration.ts';
import type { AlertRowOptions, AlertDeliveryOptions } from '../_shared/alertAdminCore.ts';
import type { AlertMatch, OpenAlertRow } from '../_shared/alertResolve.ts';
import {
  runWithBestEffortCronCheckIn,
  type CronCheckInClient,
} from '../_shared/sentryCronCheckIn.ts';
import {
  legacyAlertHoldsMissedNotice,
  MISSED_NOTICE_KEY_PREFIX,
  MISSED_NOTICE_TITLE,
  missedNoticeSentence,
  missedNotices,
  plainWaitlistFailure,
} from './cronFailureCopy.ts';

const MONITOR_SLUG = 'cron-waitlist-expiration';
// Every failure alert of this job carries this key prefix; the alert's source is
// the job itself, so a success closes only this job's alerts (MYK9-2607).
const DEDUPE_PREFIX = 'waitlist-expiration:';
const CRON_WINDOW_MS = 15 * 60 * 1_000;

interface ExpiredOfferRow extends ExpiredWaitlistOffer {
  class_id: string;
  exhibitor_id: string;
  joined_via: string | null;
}

// PostgREST silently caps a response at 1,000 rows, so read every page up front
// (the cron mutates rows out of 'offered' as it works, which would shift a live range).
export const EXPIRED_OFFERS_PAGE_SIZE = 1_000;

export async function findExpiredOffers(
  supabase: Pick<SupabaseClient, 'from'>,
  nowIso: string,
  errors: string[]
): Promise<ExpiredOfferRow[]> {
  const rows: ExpiredOfferRow[] = [];
  for (let from = 0; ; from += EXPIRED_OFFERS_PAGE_SIZE) {
    const { data, error } = await supabase
      .from('waitlist_entries')
      .select('id, class_id, exhibitor_id, promoted_entry_id, joined_via')
      .eq('status', 'offered')
      .lt('offer_expires_at', nowIso)
      .order('offer_expires_at', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + EXPIRED_OFFERS_PAGE_SIZE - 1);
    if (error) {
      errors.push(`Fetch expired: ${error.message}`);
      return rows;
    }
    const page = (data ?? []) as ExpiredOfferRow[];
    rows.push(...page);
    if (page.length < EXPIRED_OFFERS_PAGE_SIZE) return rows;
  }
}

type CronResults = { errors: string[] };

class CronWorkFailure extends Error {
  constructor(readonly results: CronResults) {
    super('Waitlist cron state work failed');
  }
}

export async function runMonitoredWaitlistCron<T extends CronResults>(args: {
  client: CronCheckInClient | null;
  work: () => Promise<T>;
  alert: (
    subject: string,
    html: string,
    options: AlertRowOptions & AlertDeliveryOptions
  ) => Promise<unknown>;
  /** Closes this job's open failure alerts once a run succeeds. Never throws in production. */
  resolveAlerts?: (
    source: string,
    match: AlertMatch,
    note: string,
    only?: (row: OpenAlertRow) => boolean
  ) => Promise<number>;
  headers?: Record<string, string>;
  now?: () => Date;
  logger?: Pick<Console, 'warn' | 'error'>;
}): Promise<Response> {
  const now = args.now ?? (() => new Date());
  const logger = args.logger ?? console;
  const startedAt = now();
  const headers = { ...args.headers, 'Content-Type': 'application/json' };
  try {
    const results = await runWithBestEffortCronCheckIn(
      args.client,
      MONITOR_SLUG,
      async () => {
        const result = await args.work();
        // The shared monitor marks thrown work as failed. Keep retryable delivery
        // errors separate: they must not turn completed state work into a failure.
        if (result.errors.length) throw new CronWorkFailure(result);
        return result;
      },
      { logger }
    );
    try {
      await args.resolveAlerts?.(
        MONITOR_SLUG,
        { dedupeKeyPrefix: DEDUPE_PREFIX },
        `Closed on its own: the next waitlist expiry run succeeded at ${now().toISOString()}.`,
        // Older run alerts kept the raw errors: one naming an unsent exhibitor
        // notice stays for a person. New ones never hold that fact (see below).
        row => !legacyAlertHoldsMissedNotice(row.detail)
      );
    } catch (resolveError) {
      logger.warn('Waitlist cron alert resolve failed:', resolveError);
    }
    return new Response(
      JSON.stringify({ success: true, timestamp: now().toISOString(), results }),
      {
        status: 200,
        headers,
      }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    const errors = error instanceof CronWorkFailure ? error.results.errors : [message];
    logger.error('Waitlist cron failed:', errors);
    const windowStart = new Date(Math.floor(startedAt.getTime() / CRON_WINDOW_MS) * CRON_WINDOW_MS);
    try {
      const message = plainWaitlistFailure(errors);
      await args.alert('Waitlist expiration cron failed', `<p>${message}</p>`, {
        source: MONITOR_SLUG,
        severity: 'error',
        dedupeKey: `${DEDUPE_PREFIX}${windowStart.toISOString()}`,
        skipEmailOnDuplicate: true,
        detail: { message },
      });
    } catch (alertError) {
      logger.warn('Waitlist cron alert failed:', alertError);
    }
    // One alert per entry whose exhibitor may not have been told. The key never
    // matches DEDUPE_PREFIX, so a good run cannot close it. A repeat for the same
    // entry hits the open row's unique index and keeps it (alertAdmin treats that
    // as a benign dedupe); once a person resolves it, a new failure alerts again.
    for (const notice of missedNotices(errors)) {
      const text = missedNoticeSentence(notice);
      try {
        await args.alert(MISSED_NOTICE_TITLE, `<p>${text}</p>`, {
          source: MONITOR_SLUG,
          severity: 'error',
          dedupeKey: `${MISSED_NOTICE_KEY_PREFIX}${notice.entryId}`,
          skipEmailOnDuplicate: true,
          detail: { message: text },
        });
      } catch (alertError) {
        logger.warn('Waitlist missed-notice alert failed:', alertError);
      }
    }
    const body =
      error instanceof CronWorkFailure
        ? { success: false, timestamp: now().toISOString(), results: error.results }
        : { success: false, error: message };
    return new Response(JSON.stringify(body), { status: 500, headers });
  }
}
