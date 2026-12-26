import {
  judgeRecordNotArrived,
  useDeliveryUnconfirmed,
  useJudgeRecordPreview,
} from '@/features/show-map/cockpit/trialPacket/judgeRecordDelivery';

/**
 * MYK9-2713: on a judge's row, says so when the emailed record did not arrive. It reads the same
 * preview answer as the record dialog (one query key), and says nothing when the judge was never
 * emailed, when it arrived, or while the answer is unknown.
 */
export function JudgeRecordDeliveryNote({
  showId,
  judgeId,
  judgeName,
  day,
}: {
  showId: string;
  judgeId: string;
  /** Named first: the note sits under the day, not on the judge's row. */
  judgeName: string;
  day: string;
}) {
  // Polls while the newest attempt is still `sent`: a provider can refuse it after the secretary
  // has closed the record, and this row is where they will look.
  const { data } = useJudgeRecordPreview({ showId, judgeId, day, poll: true });
  const notArrived = judgeRecordNotArrived(data);
  const unconfirmed = useDeliveryUnconfirmed(data?.latestAttempt);
  if (!notArrived) {
    // MYK9-2737: polling stops 15 minutes after the send, so say the answer is still missing.
    if (!unconfirmed) return null;
    return (
      <span className="block text-muted-foreground" role="status">
        {judgeName}: the email to {data?.latestAttempt?.to ?? data?.email ?? 'the judge'} was sent,
        but we have not heard whether it arrived. Open the record to check or save the PDF.
      </span>
    );
  }
  return (
    <span className="block text-destructive" role="status">
      {judgeName}:{' '}
      {notArrived.spam ? (
        <>{notArrived.to} was emailed this record.</>
      ) : (
        <>the email to {notArrived.to} did not arrive.</>
      )}{' '}
      {notArrived.reason} Open the record to save the PDF.
    </span>
  );
}
