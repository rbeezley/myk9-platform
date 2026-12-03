import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Mail } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { useQueryOnlineStatus } from '@/hooks/guestServerRead';

import {
  emailJudgeRecord,
  JudgeRecordEmailError,
  previewJudgeRecipient,
  type JudgeRecordSent,
} from './emailJudgeRecord';
import {
  didNotArrive,
  didNotArriveReason,
  markedAsSpam,
  useJudgeRecordDelivery,
} from './judgeRecordDelivery';

/** " on December 7 at 2:05 PM", in the show's time zone, or "" for a time that cannot be read. */
export function whenSent(iso: string | null, timeZone: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const day = date.toLocaleDateString('en-US', { timeZone, month: 'long', day: 'numeric' });
  const time = date
    .toLocaleTimeString('en-US', { timeZone, hour: 'numeric', minute: '2-digit' })
    .replace(/\s/g, ' ');
  return ` on ${day} at ${time}`;
}

/**
 * Emailing the judge their record. The server says who would get it and when it last went out
 * (any send that was not a failure or a bounce); the request names the judge and the day, never an
 * address. One send per show, judge and day: once it went, the button reads "Send again", which is
 * a second deliberate send with no count and no cap.
 */
export function useJudgeRecordEmail(input: {
  showId: string;
  judgeId: string;
  day: string;
  bytes: Uint8Array | null;
  /** The class labels the PDF lists, in its order. */
  classNames: readonly string[];
}) {
  const { showId, judgeId, day, bytes, classNames } = input;
  const recipient = useQuery({
    queryKey: ['judge-record-recipient', showId, judgeId, day],
    queryFn: () => previewJudgeRecipient({ showId, judgeId, day }),
    enabled: Boolean(judgeId),
    staleTime: 0,
    retry: false,
  });
  const online = useQueryOnlineStatus();
  const offline = !online || recipient.fetchStatus === 'paused';
  const [sending, setSending] = useState(false);
  // One press at a time: a second tap while a request is out is ignored, so Send again cannot
  // email twice. Each press is one request with one attempt id, made in emailJudgeRecord.
  const inFlight = useRef(false);
  // Keyed to the judge and day it was sent for, so a changed judge never shows the last one's line.
  const sentKey = `${showId}|${judgeId}|${day}`;
  const [sentState, setSent] = useState<{
    key: string;
    email: string;
    /** For the "Emailed on" line only: the server's time, else this device's clock. */
    sentAt: string;
    /** The server's own time for this send, or null for a fresh one (never the device clock). */
    serverSentAt: string | null;
    /** The newest delivery row before this send, so an older failure is not read as this one's. */
    priorRowId: string | null;
  } | null>(null);
  const sent = sentState?.key === sentKey ? sentState : null;

  const email = sent?.email ?? recipient.data?.email ?? null;
  const lastSentAt = sent?.sentAt ?? recipient.data?.lastSentAt ?? null;
  // Where the last send went: the address on file now, unless the preview says it went elsewhere.
  const lastSentTo = sent?.email ?? recipient.data?.lastSentTo ?? email;
  // MYK9-2713: the provider can refuse a send it accepted. The newest attempt not arriving, and
  // being newer than the last send that did, replaces "Emailed" and is not a send that counts.
  const delivery = useJudgeRecordDelivery({
    showId,
    judgeId,
    day,
    emails: [email, recipient.data?.lastSentTo],
  });
  const latestDelivery = delivery.data?.latest ?? null;
  const olderThanThisSend = Boolean(sent && latestDelivery?.id === sent.priorRowId);
  const failedRow =
    !olderThanThisSend &&
    didNotArrive(latestDelivery, sent?.serverSentAt ?? recipient.data?.lastSentAt ?? null)
      ? latestDelivery
      : null;
  const spam = failedRow ? markedAsSpam(failedRow) : false;
  const notArrived = failedRow
    ? {
        to: failedRow.recipient,
        reason: spam
          ? 'The judge marked it as spam. Reach them another way before emailing more.'
          : didNotArriveReason(failedRow),
        spam,
      }
    : null;
  // The preview may have counted this very attempt while it was still pending; once it is seen to
  // have failed, ask the server again and, until it answers, do not count that attempt.
  const failedRowId = failedRow?.id ?? null;
  const refetchRecipient = recipient.refetch;
  useEffect(() => {
    if (failedRowId) void refetchRecipient();
  }, [failedRowId, refetchRecipient]);
  // The one send per show, judge and day counts only a send that arrived: after a failure, an
  // earlier success (if any) is what the server still holds.
  const previewSentAt = recipient.data?.lastSentAt ?? null;
  const previewCountedTheFailure =
    failedRow && previewSentAt
      ? new Date(previewSentAt).getTime() === new Date(failedRow.attemptedAt).getTime()
      : false;
  const countedSentAt = failedRow ? (previewCountedTheFailure ? null : previewSentAt) : lastSentAt;

  const send = async () => {
    if (!bytes || !judgeId || offline || inFlight.current) return;
    inFlight.current = true;
    setSending(true);
    try {
      const result: JudgeRecordSent = await emailJudgeRecord({
        showId,
        judgeId,
        day,
        bytes,
        classNames,
        sendAgain: Boolean(countedSentAt),
      });
      // `alreadySent` means another press (or another device) got there first: say when it went.
      setSent({
        key: sentKey,
        email: result.email,
        sentAt: result.sentAt ?? new Date().toISOString(),
        serverSentAt: result.sentAt,
        priorRowId: latestDelivery?.id ?? null,
      });
      void delivery.refetch();
    } catch (error) {
      toast.error(
        error instanceof JudgeRecordEmailError
          ? error.message
          : "The judge's record could not be emailed. Save the PDF and pass it on."
      );
      if (error instanceof JudgeRecordEmailError && error.code !== 'failed') {
        void recipient.refetch();
      }
      // The function logs a failed attempt before it answers with the error: show it as the status.
      void delivery.refetch();
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  };

  return {
    email,
    lastSentAt: failedRow ? countedSentAt : lastSentAt,
    lastSentTo,
    notArrived,
    sending,
    send,
    offline,
    checking: Boolean(judgeId) && recipient.isPending,
    checkFailed: recipient.isError,
    noEmail: !email && (!judgeId || Boolean(recipient.data)),
  };
}

export function JudgeRecordEmailStatus({
  email: state,
  judgeName,
  timeZone,
}: {
  email: ReturnType<typeof useJudgeRecordEmail>;
  judgeName: string;
  timeZone: string;
}) {
  const { email, lastSentAt, lastSentTo, notArrived } = state;
  return (
    <div className="text-sm" role="status">
      {email && notArrived ? (
        <span className="text-destructive">
          {notArrived.spam ? (
            <>
              <strong>{notArrived.to}</strong> was emailed this record. {notArrived.reason}
            </>
          ) : (
            <>
              The email to <strong>{notArrived.to}</strong> did not arrive. {notArrived.reason}
            </>
          )}{' '}
          Save the PDF and pass it on.
        </span>
      ) : email && lastSentAt ? (
        <span>
          Emailed{whenSent(lastSentAt, timeZone)} to <strong>{lastSentTo ?? email}</strong>.
          {lastSentTo && lastSentTo !== email && <> The judge&apos;s email is now {email}.</>} Send
          it again only if the judge lost it.
        </span>
      ) : email ? (
        <span>
          The email goes to <strong>{email}</strong>, the address on file for {judgeName}.
        </span>
      ) : state.offline ? (
        <span className="text-muted-foreground">
          Emailing needs a connection. You can still print or save the PDF.
        </span>
      ) : state.checkFailed ? (
        <span className="text-muted-foreground">
          The judge&apos;s email could not be checked. You can still print or save the PDF.
        </span>
      ) : state.noEmail ? (
        <span className="text-muted-foreground">
          {judgeName} has no email on file. Save the PDF and pass it on.
        </span>
      ) : (
        <span className="text-muted-foreground">Checking the judge&apos;s email…</span>
      )}
    </div>
  );
}

export function JudgeRecordEmailButton({
  email: state,
  ready,
}: {
  email: ReturnType<typeof useJudgeRecordEmail>;
  ready: boolean;
}) {
  if (!state.email || state.notArrived?.spam) return null;
  const again = Boolean(state.lastSentAt);
  return (
    <Button
      type="button"
      size="touch"
      variant="outline"
      disabled={!ready || state.sending || state.offline}
      onClick={() => void state.send()}
    >
      <Mail className="mr-2 h-4 w-4" aria-hidden="true" />
      {state.sending ? 'Sending…' : again ? 'Send again' : 'Email the judge their record'}
    </Button>
  );
}
