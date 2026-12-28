import { lazy, Suspense, useState } from 'react';

import { formatTrialLabel } from '@myk9/core';

import { Button } from '@/components/ui/button';
import { lifecycleFor } from '@/features/show-map/cockpit/buildSecretaryCockpitSnapshot';
import { formatCoverDate } from '@/features/show-map/cockpit/trialPacket/judgeCoverDate';
import type { ReportDataState } from '@/hooks/queries/reportReadiness';
import { useQueryOnlineStatus } from '@/hooks/guestServerRead';
import { useReportData } from '@/hooks/queries/useReportData';
import { useFastShowDetails } from '@/hooks/useFastShowDetails';
import type { DbClass, DbTrial } from '@/types/database-mappings';
import { resolveClassJudgeName } from '@/utils/classJudgeDisplay';

// The same panel a trial's menu opens on Show Desk; loaded only when a packet is opened.
const TrialPacketPanel = lazy(() =>
  import('@/features/show-map/cockpit/trialPacket/TrialPacketPanel').then(module => ({
    default: module.TrialPacketPanel,
  }))
);

const NO_JUDGE = 'Judge to be announced';

const WAITING_MESSAGE: Partial<Record<ReportDataState, string>> = {
  unavailable: 'No connection, so the trials could not be loaded. Reconnect, then try again.',
  error: 'The trials could not be loaded.',
};

/** A row's second line until the class list has arrived: never a count of zero for "not known". */
const CLASSES_MESSAGE: Partial<Record<ReportDataState, string>> = {
  unavailable: 'No connection, so the classes could not be loaded.',
  error: 'The classes could not be loaded.',
};

/**
 * MYK9-3424: the Reports entry for the before-trial packet. It lists the trials and opens the
 * existing packet panel for one; a show with a single trial opens it straight away.
 */
export function BeforeTrialPacketCard({
  showId,
  visible,
}: {
  showId: string | undefined;
  /** False while a phone shows the report list: the panel is a portal and would cover it. */
  visible: boolean;
}) {
  const {
    show: currentShow,
    isError: showFailed,
    refetch: refetchShow,
  } = useFastShowDetails(showId);
  // Its own whole-show read: the page's trial and class picks must not narrow this list.
  const { show, trials, classes, dataState, refetch } = useReportData({
    show: currentShow,
    trialId: 'all',
    classId: 'all',
    catalogNumbers: false,
    needsSavedCopy: false,
  });
  // `undefined` until she picks or closes one; the single-trial default applies only until then.
  const [picked, setPicked] = useState<string | null | undefined>(undefined);

  const rows = [...((trials ?? []) as unknown as DbTrial[])].sort(
    (a, b) =>
      (a.date ?? '').localeCompare(b.date ?? '') ||
      String(a.trial_number ?? '').localeCompare(String(b.trial_number ?? ''), undefined, {
        numeric: true,
      })
  );
  const onlyTrialId = visible && rows.length === 1 ? rows[0]?.id : null;
  const openTrialId = picked === undefined ? onlyTrialId : picked;
  // With no show (failed, or paused offline) only the show can be retried: the report reads
  // wait on it, and asking them by hand would query with an empty show id.
  const retry = currentShow ? () => refetch() : refetchShow;
  // A show lookup paused offline never fails, and the report reads behind it just look busy.
  const online = useQueryOnlineStatus();
  const showState: ReportDataState | null = showFailed
    ? 'error'
    : !currentShow && !online
      ? 'unavailable'
      : null;
  const readState = showState ?? dataState;

  if (rows.length === 0) {
    if (readState !== 'ready') {
      return (
        <div role="status" className="space-y-2 text-sm text-muted-foreground">
          <p>{WAITING_MESSAGE[readState] ?? 'Loading trials.'}</p>
          <Button type="button" variant="outline" className="min-h-11" onClick={retry}>
            Try again
          </Button>
        </div>
      );
    }
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Add a trial before printing the packet.
      </p>
    );
  }

  return (
    <>
      <ul aria-label="Trials" className="divide-y rounded-lg border">
        {rows.map(trial => {
          const live = ((classes ?? []) as unknown as DbClass[]).filter(
            item =>
              item.trial_id === trial.id && lifecycleFor(item.status ?? undefined) !== 'cancelled'
          );
          const judges = [
            ...new Set(
              live.map(item => resolveClassJudgeName(item, show?.assignedJudges ?? [], NO_JUDGE))
            ),
          ];
          const label = formatTrialLabel({ name: trial.name, trialNumber: trial.trial_number });
          const date = trial.date ? formatCoverDate(trial.date) : '';
          return (
            <li key={trial.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
              <span>
                <span className="block font-semibold">
                  {[label, date].filter(Boolean).join(' · ')}
                </span>
                <span className="block text-sm text-muted-foreground">
                  {classes
                    ? [`${live.length} ${live.length === 1 ? 'class' : 'classes'}`, ...judges].join(
                        ' · '
                      )
                    : (CLASSES_MESSAGE[readState] ?? 'Loading classes.')}
                </span>
              </span>
              <Button
                type="button"
                className="min-h-11"
                aria-label={`Open packet for ${[label, date].filter(Boolean).join(', ')}`}
                onClick={() => setPicked(trial.id)}
              >
                Open packet
              </Button>
            </li>
          );
        })}
      </ul>
      {!classes && CLASSES_MESSAGE[readState] && (
        <Button type="button" variant="outline" className="mt-3 min-h-11" onClick={retry}>
          Try again
        </Button>
      )}
      <p className="mt-3 text-sm text-muted-foreground">
        Also in the menu beside each trial on Show Desk.
      </p>
      {showId && openTrialId && (
        <Suspense fallback={null}>
          <TrialPacketPanel
            open
            showId={showId}
            trialId={openTrialId}
            onClose={() => setPicked(null)}
          />
        </Suspense>
      )}
    </>
  );
}
