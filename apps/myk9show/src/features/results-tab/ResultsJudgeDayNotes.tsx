import {
  judgeRecordReminder,
  type JudgeRecord,
} from '@/features/show-map/cockpit/trialPacket/judgeRecord';

import { JudgeRecordDeliveryNote } from './JudgeRecordDeliveryNote';

/**
 * What a judge day must show folded or not: the registry's hand-off reminder once initials are in,
 * and a record email that did not arrive. Rendered under the day, outside its fold, and nowhere
 * else (MYK9-3591).
 */
export function ResultsJudgeDayNotes({
  showId,
  records,
}: {
  showId: string;
  records: readonly JudgeRecord[];
}) {
  const recorded = records.filter(record => record.ready);
  const reminders = [...new Set(recorded.map(record => judgeRecordReminder(record.registryId)))];
  return (
    <div className="space-y-1 px-3 pb-1 text-sm empty:hidden">
      {reminders.map(
        reminder =>
          reminder && (
            <p key={reminder} className="text-muted-foreground">
              {reminder}
            </p>
          )
      )}
      {recorded.map(
        record =>
          record.judgeId && (
            <JudgeRecordDeliveryNote
              key={record.key}
              showId={showId}
              judgeId={record.judgeId}
              judgeName={record.judgeName}
              day={record.day}
            />
          )
      )}
    </div>
  );
}
