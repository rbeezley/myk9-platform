import { queryOptions, useQuery } from '@tanstack/react-query';
import { useEffect, useReducer } from 'react';

import { getEmailAdviceNextStep } from '@/features/email-delivery-history/readModel';

import { previewJudgeRecipient, type JudgeRecipientPreview } from './emailJudgeRecord';

/** `email_log` statuses that mean the mail did not reach the judge (the server's own list). */
const NOT_ARRIVED = new Set(['failed', 'bounced', 'complained', 'suppressed']);
const POLL_MS = 10_000;
/** MYK9-2737: stop asking this long after the send; a webhook that has not landed by then is not coming soon. */
export const POLL_MAX_AGE_MS = 15 * 60_000;

type Attempt = Pick<NonNullable<JudgeRecipientPreview['latestAttempt']>, 'at' | 'status'>;

/** The newest attempt is `sent` and still young enough that a delivery answer may yet arrive. */
export function isAwaitingDelivery(attempt: Attempt | null | undefined, now = Date.now()): boolean {
  if (attempt?.status !== 'sent') return false;
  const sentAt = Date.parse(attempt.at);
  return Number.isNaN(sentAt) || now - sentAt <= POLL_MAX_AGE_MS;
}

/** The newest attempt is still `sent` after the age bound: polling has stopped without an answer. */
export function isDeliveryUnconfirmed(
  attempt: Attempt | null | undefined,
  now = Date.now()
): boolean {
  return attempt?.status === 'sent' && !isAwaitingDelivery(attempt, now);
}

export function judgeRecordPreviewKey(showId: string, judgeId: string, day: string) {
  return ['judge-record-preview', showId, judgeId, day] as const;
}

interface JudgeRecordPreviewInput {
  showId: string;
  judgeId: string;
  day: string;
  poll?: boolean;
}

/**
 * MYK9-2713: the one answer to "did this judge's record arrive?". The `send-judge-record` preview
 * returns the newest attempt for the show, judge and day; the dialog and the Results judge row
 * and the Finish line both read it through this one query key, so they never disagree. A provider can refuse a send
 * seconds after accepting it, so `poll` keeps asking while the newest attempt is still `sent`, for
 * at most `POLL_MAX_AGE_MS` after the send (MYK9-2737).
 */
export function useJudgeRecordPreview(input: JudgeRecordPreviewInput) {
  return useQuery(judgeRecordPreviewOptions(input));
}

/** The query itself, for a list that asks about several judges at once (MYK9-3702). */
export function judgeRecordPreviewOptions({
  showId,
  judgeId,
  day,
  poll = false,
}: JudgeRecordPreviewInput) {
  return queryOptions({
    queryKey: judgeRecordPreviewKey(showId, judgeId, day),
    queryFn: () => previewJudgeRecipient({ showId, judgeId, day }),
    enabled: Boolean(judgeId),
    staleTime: 0,
    retry: false,
    refetchInterval: query =>
      poll && isAwaitingDelivery(query.state.data?.latestAttempt) ? POLL_MS : false,
  });
}

/**
 * MYK9-2737: `isDeliveryUnconfirmed`, kept current on a mounted screen. Nothing else re-renders a
 * row when the 15 minutes pass (the preview data is unchanged), so this schedules one render at
 * the deadline.
 */
export function useDeliveryUnconfirmed(attempt: Attempt | null | undefined): boolean {
  const [, tick] = useReducer((n: number) => n + 1, 0);
  const status = attempt?.status;
  const at = attempt?.at;
  useEffect(() => {
    if (status !== 'sent' || !at) return;
    const sentAt = Date.parse(at);
    if (Number.isNaN(sentAt)) return;
    const wait = sentAt + POLL_MAX_AGE_MS - Date.now();
    if (wait < 0) {
      // The deadline passed between render and effect: render once more so the note shows.
      tick();
      return;
    }
    const timer = setTimeout(tick, wait + 1);
    return () => clearTimeout(timer);
  }, [status, at]);
  return isDeliveryUnconfirmed(attempt);
}

export interface JudgeRecordNotArrived {
  /** Who it was sent to. */
  to: string;
  /** The reason in plain words, from the same wording as the entry form's email history. */
  reason: string;
  /** The judge marked it as spam: another email to them is the wrong answer. */
  spam: boolean;
}

/** The newest attempt did not arrive, or null (arrived, still pending, never sent, or unknown). */
export function judgeRecordNotArrived(
  preview: Pick<JudgeRecipientPreview, 'latestAttempt' | 'email'> | null | undefined
): JudgeRecordNotArrived | null {
  const attempt = preview?.latestAttempt;
  if (!attempt || !NOT_ARRIVED.has(attempt.status)) return null;
  return {
    to: attempt.to ?? preview.email ?? 'the judge',
    reason: getEmailAdviceNextStep(attempt.status, 'judge'),
    spam: attempt.status === 'complained',
  };
}
