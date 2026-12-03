import { useQuery } from '@tanstack/react-query';

import { getEmailAdviceNextStep } from '@/features/email-delivery-history/readModel';

import { previewJudgeRecipient, type JudgeRecipientPreview } from './emailJudgeRecord';

/** `email_log` statuses that mean the mail did not reach the judge (the server's own list). */
const NOT_ARRIVED = new Set(['failed', 'bounced', 'complained', 'suppressed']);
const POLL_MS = 10_000;

export function judgeRecordPreviewKey(showId: string, judgeId: string, day: string) {
  return ['judge-record-preview', showId, judgeId, day] as const;
}

/**
 * MYK9-2713: the one answer to "did this judge's record arrive?". The `send-judge-record` preview
 * returns the newest attempt for the show, judge and day; the dialog and the Results judge row
 * both read it through this one query key, so they never disagree. A provider can refuse a send
 * seconds after accepting it, so `poll` keeps asking while the newest attempt is still `sent`.
 */
export function useJudgeRecordPreview(input: {
  showId: string;
  judgeId: string;
  day: string;
  poll?: boolean;
}) {
  const { showId, judgeId, day, poll = false } = input;
  return useQuery({
    queryKey: judgeRecordPreviewKey(showId, judgeId, day),
    queryFn: () => previewJudgeRecipient({ showId, judgeId, day }),
    enabled: Boolean(judgeId),
    staleTime: 0,
    retry: false,
    refetchInterval: query =>
      poll && query.state.data?.latestAttempt?.status === 'sent' ? POLL_MS : false,
  });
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
