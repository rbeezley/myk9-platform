import { CheckCircle2, ChevronRight, Circle } from 'lucide-react';
import { Link } from 'react-router-dom';

import { Button } from '@/components/ui/button';
import {
  judgeRecordNotArrived,
  useDeliveryUnconfirmed,
} from '@/features/show-map/cockpit/trialPacket/judgeRecordDelivery';
import type { JudgeRecipientPreview } from '@/features/show-map/cockpit/trialPacket/emailJudgeRecord';
import type { JudgeRecord } from '@/features/show-map/cockpit/trialPacket/judgeRecord';
import { whenSent } from '@/features/show-map/cockpit/trialPacket/useJudgeRecordEmail';
import { judgeSignOffWording } from '@/features/show-map/judgeSignOff';
import { cn } from '@/lib/utils';

import { judgeDayAnchorId } from './resultsTabRoutes';

/** What this line knows about the send. Only `confirmed` carries an answer to show. */
export type JudgeRecordRead =
  | { status: 'none' | 'checking' | 'offline' | 'failed' }
  | { status: 'confirmed'; answer: JudgeRecipientPreview };

/** One judge's day on the "Email judges their scores" list: where it stands, and the one action. */
export function ResultsJudgeRecordRow({
  record,
  read,
  timeZone,
  initialsLink,
  onOpen,
}: {
  record: JudgeRecord;
  read: JudgeRecordRead;
  timeZone: string;
  /** Where this judge's day takes its initials; null when it has no row to go to. */
  initialsLink: { search: string; dayKey: string } | null;
  onOpen: (record: JudgeRecord) => void;
}) {
  const who = `${record.judgeName}, ${record.dayLabel}`;
  const signed = judgeSignOffWording(record.registryId) !== judgeSignOffWording('AKC');
  const answer = read.status === 'confirmed' ? read.answer : undefined;
  const notArrived = judgeRecordNotArrived(answer);
  const unconfirmed = useDeliveryUnconfirmed(answer?.latestAttempt);
  const sentAt = answer?.lastSentAt ?? null;
  const sentTo = answer?.lastSentTo ?? answer?.email ?? answer?.latestAttempt?.to ?? 'the judge';
  const delivered = Boolean(sentAt) && !notArrived && !unconfirmed;
  const noAddress = record.ready && (!record.judgeId || (Boolean(answer) && !answer?.email));

  let detail: string;
  if (!record.ready) {
    detail = `Record the ${signed ? 'signature' : 'initials'} first`;
  } else if (notArrived) {
    detail = `${
      notArrived.spam
        ? `${notArrived.to} was emailed these scores.`
        : `The email to ${notArrived.to} did not arrive.`
    } ${notArrived.reason} Save the PDF and pass it on.`;
  } else if (sentAt && unconfirmed) {
    detail = `Sent${whenSent(sentAt, timeZone)} to ${sentTo}, but we have not heard whether it arrived.`;
  } else if (sentAt) {
    detail = `Sent${whenSent(sentAt, timeZone)} to ${sentTo}`;
  } else if (noAddress) {
    detail =
      answer?.reason === 'not_assigned'
        ? 'No longer assigned to this day'
        : 'No email on file for the judge';
  } else if (answer) {
    detail = 'Not sent yet';
  } else if (read.status === 'offline') {
    detail = 'Emailing needs a connection';
  } else if (read.status === 'failed') {
    detail = 'Could not check whether it was sent';
  } else {
    detail = 'Checking…';
  }

  // What cannot be sent from here never offers to send, whatever went before (the panel hides
  // or disables its own button for the same states). Sending is the loud action.
  const action =
    notArrived || noAddress
      ? 'Open to save the PDF'
      : read.status === 'offline' || read.status === 'failed'
        ? 'Open the scores'
        : sentAt
          ? 'View or send again'
          : 'Email scores';
  const variant =
    action === 'Email scores' ? 'default' : action === 'View or send again' ? 'ghost' : 'outline';
  const Mark = delivered ? CheckCircle2 : Circle;

  return (
    <li className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
      <Mark
        className={cn('h-5 w-5 flex-none', delivered ? 'text-success' : 'text-muted-foreground')}
        aria-hidden="true"
      />
      <span className="min-w-0 flex-1 basis-40">
        <span className="block font-medium">{`${record.judgeName} · ${record.dayLabel}`}</span>
        <span
          className={cn(
            'block break-words',
            notArrived ? 'text-destructive' : 'text-muted-foreground'
          )}
          role={notArrived || unconfirmed ? 'status' : undefined}
        >
          {detail}
        </span>
      </span>
      <span className="ml-auto">
        {record.ready ? (
          <Button
            type="button"
            variant={variant}
            className="min-h-11"
            aria-label={`${action}: ${who}`}
            onClick={() => onOpen(record)}
          >
            {action}
          </Button>
        ) : (
          initialsLink && (
            <Link
              to={{ search: initialsLink.search, hash: judgeDayAnchorId(initialsLink.dayKey) }}
              aria-label={`Go to ${signed ? 'signature' : 'initials'}: ${who}`}
              className="inline-flex min-h-11 items-center gap-1 font-medium text-primary"
            >
              Go to {signed ? 'signature' : 'initials'}
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          )
        )}
      </span>
    </li>
  );
}
