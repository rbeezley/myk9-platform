import {
  judgeRecordNotArrived,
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
  day,
}: {
  showId: string;
  judgeId: string;
  day: string;
}) {
  const { data } = useJudgeRecordPreview({ showId, judgeId, day });
  const notArrived = judgeRecordNotArrived(data);
  if (!notArrived) return null;
  return (
    <span className="block text-destructive" role="status">
      The email to {notArrived.to} did not arrive. {notArrived.reason} Open the record to save the
      PDF.
    </span>
  );
}
