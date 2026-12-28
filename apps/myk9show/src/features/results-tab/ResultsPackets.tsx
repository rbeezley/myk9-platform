import { useMemo, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';

import { buildJudgeRecords } from '@/features/show-map/cockpit/trialPacket/judgeRecord';
import { useJudgeSignOffMutations } from '@/features/show-map/useJudgeSignOffMutations';
import { TrialPacketPanel } from '@/features/show-map/cockpit/trialPacket/TrialPacketPanel';
import { isShowClosedOut } from '@/features/show-workbench/showCloseOutShow';
import { canCloseShowStatus } from '@/features/show-workbench/reopenShow';
import { useFastShowDetails } from '@/hooks/useFastShowDetails';
import type { SecretaryEntry } from '@/services/database/entries';
import type { CloseoutFlaggedPulls } from '@/features/show-closeout/useCloseoutFlaggedPulls';
import type { PaymentDueRead } from '@/features/show-closeout/paymentDue';
import type { SyncableTrial } from '@/store/trial-store-types';

import type { ResultsClassRow } from './buildResultsClassRows';
import { ResultsFinishRow } from './ResultsFinishRow';
import { findUnjudgedGroups, ResultsJudgeProgress } from './ResultsJudgeProgress';
import { ResultsJudgeRecords } from './ResultsJudgeRecords';

type OpenPacket =
  | { kind: 'judge-review'; judgeKey: string; day: string }
  | { kind: 'judge-record'; judgeKey: string; day: string }
  | { kind: 'after-show'; trialId: string };

const NO_CORRECTIONS = new Map<string, never[]>();

/**
 * The end-of-show paperwork on Results (MYK9-1924 phases 2a and 2b): one row per judge per day
 * with the judge review packet and the initials, a second list to email each judge their scores,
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
  showStatus,
  closedAt,
  timeZone,
  headerAction,
}: {
  showId: string;
  trials: readonly SyncableTrial[];
  rows: readonly ResultsClassRow[];
  entries: readonly SecretaryEntry[];
  entriesTrusted: boolean;
  flaggedPulls: CloseoutFlaggedPulls;
  paymentDue: PaymentDueRead;
  entriesReadable: boolean;
  /** The show's status on this device; absent = read the page's show. */
  showStatus?: string | null | undefined;
  closedAt?: string | null | undefined;
  timeZone: string;
  /** Beside the "Finish the show" heading (Show Stats, MYK9-3249). */
  headerAction?: ReactNode;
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
  // One block for the whole show, under the first initials step; every registry's step links to it.
  const dayKeyByClassId = useMemo(
    () => new Map(rows.map(row => [row.id, row.judgeDayKey])),
    [rows]
  );
  const judgeDayRows = (
    <ResultsJudgeProgress
      // A new show starts with its own open and closed days.
      key={showId}
      showId={showId}
      rows={rows}
      records={records}
      unjudged={unjudged}
      printed={printed}
      returnTo={`${pathname}${search}`}
      pending={signOff.isPending}
      onPrint={record =>
        setPacket({ kind: 'judge-review', judgeKey: record.judgeKey, day: record.day })
      }
      onRecordInitials={(classIds, id) => signOff.recordSignOff({ classIds, registryId: id })}
      onUndo={(classId, id) => signOff.clearSignOff({ classIds: [classId], registryId: id })}
    />
  );
  // One status for both close checks: the replica's, else the one the page already holds.
  const status = showStatus ?? show?.status;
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
        headerAction={headerAction}
        closed={isShowClosedOut(status)}
        unpublished={!!status && !canCloseShowStatus(status)}
        statusUnknown={!status}
        closedAt={closedAt}
        judgeDays={
          records.length > 0 || unjudged.length > 0
            ? {
                dayKeyByClassId,
                rows: judgeDayRows,
                records: (
                  <ResultsJudgeRecords
                    key={showId}
                    showId={showId}
                    rows={rows}
                    records={records}
                    timeZone={timeZone}
                    onOpenRecord={record =>
                      setPacket({
                        kind: 'judge-record',
                        judgeKey: record.judgeKey,
                        day: record.day,
                      })
                    }
                  />
                ),
              }
            : undefined
        }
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
