import { useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';

import { buildJudgeRecords } from '@/features/show-map/cockpit/trialPacket/judgeRecord';
import { useJudgeSignOffMutations } from '@/features/show-map/useJudgeSignOffMutations';
import { TrialPacketPanel } from '@/features/show-map/cockpit/trialPacket/TrialPacketPanel';
import { useFastShowDetails } from '@/hooks/useFastShowDetails';
import type { SecretaryEntry } from '@/services/database/entries';
import type { CloseoutFlaggedPulls } from '@/features/show-closeout/useCloseoutFlaggedPulls';
import type { PaymentDueRead } from '@/features/show-closeout/paymentDue';
import type { SyncableTrial } from '@/store/trial-store-types';

import type { ResultsClassRow } from './buildResultsClassRows';
import { ResultsFinishRow } from './ResultsFinishRow';
import {
  buildRecordGroups,
  findUnjudgedGroups,
  judgeDayOwes,
  ResultsJudgeProgress,
} from './ResultsJudgeProgress';

type OpenPacket =
  | { kind: 'judge-review'; judgeKey: string; day: string }
  | { kind: 'judge-record'; judgeKey: string; day: string }
  | { kind: 'after-show'; trialId: string };

const registryKey = (registryId: string) => registryId.trim().toUpperCase();

const NO_CORRECTIONS = new Map<string, never[]>();

/**
 * The end-of-show paperwork on Results (MYK9-1924 phases 2a and 2b): one row per judge per day
 * with the judge review packet, the initials and, once the day is initialled, the judge's record,
 * and the finish row with the after-show packet. Both open the Show Desk's one packet panel;
 * nothing here builds a second print surface. Which judge-days were printed in full is this page's
 * memory (MYK9-2693 D5): it moves the day's button on to "Record initials" until a reload.
 */
export function ResultsPackets({
  showId,
  trials,
  rows,
  entries,
  entriesTrusted,
  flaggedPulls,
  paymentDue,
  entriesReadable,
  timeZone,
}: {
  showId: string;
  trials: readonly SyncableTrial[];
  rows: readonly ResultsClassRow[];
  entries: readonly SecretaryEntry[];
  entriesTrusted: boolean;
  flaggedPulls: CloseoutFlaggedPulls;
  paymentDue: PaymentDueRead;
  entriesReadable: boolean;
  timeZone: string;
}) {
  const { show } = useFastShowDetails(showId);
  const { pathname, search } = useLocation();
  const [packet, setPacket] = useState<OpenPacket | null>(null);
  const [printed, setPrinted] = useState<ReadonlySet<string>>(() => new Set());
  const signOff = useJudgeSignOffMutations();
  // Corrections are read only when the panel opens, so the progress list builds without them.
  const records = useMemo(
    () => buildJudgeRecords({ rows, entryInfo: entries, correctionsByEntryId: NO_CORRECTIONS }),
    [rows, entries]
  );
  const unjudged = useMemo(() => findUnjudgedGroups(showId, rows), [showId, rows]);
  const groups = useMemo(() => buildRecordGroups(showId, rows, records), [showId, rows, records]);
  // Per registry: judge-days still owing initials. A registry listed here has judge-day rows.
  const dueByRegistry = useMemo(() => {
    const due = new Map<string, number>();
    const add = (registryId: string, owes: boolean) => {
      const key = registryKey(registryId);
      due.set(key, (due.get(key) ?? 0) + (owes ? 1 : 0));
    };
    for (const record of records) add(record.registryId, judgeDayOwes(groups.get(record.key)));
    for (const group of unjudged) add(group.registryId, judgeDayOwes(group));
    return due;
  }, [records, groups, unjudged]);
  const renderJudgeDays = (registryId: string, anchored: boolean) => {
    const key = registryKey(registryId);
    return (
      <ResultsJudgeProgress
        showId={showId}
        rows={rows}
        records={records.filter(record => registryKey(record.registryId) === key)}
        unjudged={unjudged.filter(group => registryKey(group.registryId) === key)}
        groups={groups}
        anchored={anchored}
        printed={printed}
        returnTo={`${pathname}${search}`}
        pending={signOff.isPending}
        onPrint={record =>
          setPacket({ kind: 'judge-review', judgeKey: record.judgeKey, day: record.day })
        }
        onOpenRecord={record =>
          setPacket({ kind: 'judge-record', judgeKey: record.judgeKey, day: record.day })
        }
        onRecordInitials={(classIds, id) => signOff.recordSignOff({ classIds, registryId: id })}
        onUndo={(classId, id) => signOff.clearSignOff({ classIds: [classId], registryId: id })}
      />
    );
  };
  return (
    <>
      <ResultsFinishRow
        showId={showId}
        trials={trials}
        rows={rows}
        entries={entries}
        entriesTrusted={entriesTrusted}
        flaggedPulls={flaggedPulls}
        paymentDue={paymentDue}
        entriesReadable={entriesReadable}
        onOpenAfterShow={trialId => setPacket({ kind: 'after-show', trialId })}
        judgeDays={dueByRegistry.size > 0 ? { dueByRegistry, render: renderJudgeDays } : undefined}
      />
      {packet?.kind === 'judge-review' && (
        <TrialPacketPanel
          open
          mode="judge-review"
          showId={showId}
          onClose={() => setPacket(null)}
          review={{
            rows,
            entries,
            showName: show?.name ?? '',
            timeZone,
            judgeKey: packet.judgeKey,
            day: packet.day,
            onPrinted: done =>
              setPrinted(current => {
                const next = new Set(current);
                for (const item of done) next.add(`${item.judgeKey}|${item.day}`);
                return next;
              }),
          }}
        />
      )}
      {packet?.kind === 'judge-record' && (
        <TrialPacketPanel
          open
          mode="judge-record"
          showId={showId}
          onClose={() => setPacket(null)}
          record={{
            rows,
            entries,
            showName: show?.name ?? '',
            timeZone,
            judgeKey: packet.judgeKey,
            day: packet.day,
          }}
        />
      )}
      {packet?.kind === 'after-show' && (
        <TrialPacketPanel
          open
          mode="after-show"
          showId={showId}
          trialId={packet.trialId}
          onClose={() => setPacket(null)}
        />
      )}
    </>
  );
}
