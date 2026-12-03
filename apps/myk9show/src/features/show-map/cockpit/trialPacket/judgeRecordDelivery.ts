import { useQuery } from '@tanstack/react-query';

import type { EmailDeliverySupabaseClient } from '@/features/email-delivery-history/api';
import {
  normalizeEmailDeliveryRow,
  type EmailDeliveryHistoryRow,
} from '@/features/email-delivery-history/readModel';
import {
  fetchShowEmailDeliveryHistoryForRecipients,
  normalizeRecipientEmails,
} from '@/features/email-delivery-history/recipientsHistory';
import { supabase } from '@/lib/supabase-client';

/**
 * The `email_log.related_id` send-judge-record writes for a show, judge and day: a uuid made from
 * the SHA-256 of this key (`_shared/trialPacket/judgeRecord.ts`, `uuidFromKey`). The server never
 * returns it, so the same derivation is repeated here to find this record's row in the delivery
 * history; the known-answer test pins both to one value.
 */
export async function judgeRecordRelatedId(
  showId: string,
  judgeId: string,
  day: string
): Promise<string> {
  const key = `judge-record-${showId}-${judgeId}-${day}`;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  const hex = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join(
    ''
  );
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `4${hex.slice(13, 16)}`,
    `8${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join('-');
}

/** Statuses that mean the email did not reach the judge. The history maps `suppressed` to `failed`. */
const NOT_ARRIVED = new Set<EmailDeliveryHistoryRow['status']>(['bounced', 'failed', 'complained']);

export interface JudgeRecordDelivery {
  /** The newest delivery-history row for this judge and day, or null when none was found. */
  latest: EmailDeliveryHistoryRow | null;
}

/** The newest `judge_record` row for this related id, whatever its status. */
export function newestJudgeRecordRow(
  rows: readonly EmailDeliveryHistoryRow[],
  relatedId: string
): EmailDeliveryHistoryRow | null {
  const own = rows.filter(row => row.sourceKind === 'judge_record' && row.relatedId === relatedId);
  own.sort((a, b) => (a.attemptedAt < b.attemptedAt ? 1 : a.attemptedAt > b.attemptedAt ? -1 : 0));
  return own[0] ?? null;
}

/** The newest send did not arrive, and is newer than the last successful one the server counts. */
export function didNotArrive(
  latest: EmailDeliveryHistoryRow | null,
  lastSentAt: string | null
): latest is EmailDeliveryHistoryRow {
  if (!latest || !NOT_ARRIVED.has(latest.status)) return false;
  if (!lastSentAt) return true;
  // Parsed, not compared as text: the RPC writes `+00:00` with microseconds, the function `Z`.
  return new Date(latest.attemptedAt).getTime() >= new Date(lastSentAt).getTime();
}

/** The recipient marked it as spam: another email to them is the wrong answer. */
export function markedAsSpam(row: EmailDeliveryHistoryRow): boolean {
  return row.status === 'complained';
}

/** Plain words for why it did not arrive, from the delivery history's own mapping. */
export function didNotArriveReason(row: EmailDeliveryHistoryRow): string {
  return row.failureSummary ?? 'The provider could not deliver this email.';
}

const POLL_MS = 10_000;

/**
 * MYK9-2713: what became of the last send. The provider accepts a request and may refuse it
 * seconds later (a suppressed address), so "sent" at hand-off is not "arrived". Read from the same
 * delivery history as Messages → Email delivery, narrowed to the judge's address, and polled for a
 * couple of minutes while the newest row is still "sent".
 */
export function useJudgeRecordDelivery(input: {
  showId: string;
  judgeId: string;
  day: string;
  emails: readonly (string | null | undefined)[];
}) {
  const { showId, judgeId, day } = input;
  const emails = normalizeRecipientEmails(input.emails);
  return useQuery({
    queryKey: ['judge-record-delivery', showId, judgeId, day, emails.join(',')],
    queryFn: async (): Promise<JudgeRecordDelivery> => {
      const relatedId = await judgeRecordRelatedId(showId, judgeId, day);
      const page = await fetchShowEmailDeliveryHistoryForRecipients({
        supabase: supabase as unknown as EmailDeliverySupabaseClient,
        showId,
        recipientEmails: emails,
      });
      return {
        latest: newestJudgeRecordRow(page.rows.map(normalizeEmailDeliveryRow), relatedId),
      };
    },
    enabled: Boolean(judgeId) && emails.length > 0,
    staleTime: 0,
    retry: false,
    refetchInterval: query => {
      const latest = query.state.data?.latest;
      // Still unconfirmed: keep asking while the dialog is open, a provider can bounce late.
      return latest?.status === 'sent' ? POLL_MS : false;
    },
  });
}
