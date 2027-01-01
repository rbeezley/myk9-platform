/**
 * "Every dog has a result. Mark class complete" in the entry list's sticky header (MYK9-2013).
 * Logic in `markClassComplete.ts`; the write is the Status dialog's own (`updateClassStatus`).
 * With the last scores still unsent it shows "Class completed" instead (MYK9-3796).
 */
import { useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import type { RingsideReplication } from '@myk9/ringside';
import { Button } from '@/components/ui/button';
import { replicatedClassesTable } from '@/services/replication/ReplicatedClassesTable';
import { logger } from '@/utils/logger';
import {
  isClassCompleted,
  shouldOfferMarkComplete,
  type ClassCompletionFields,
} from './markClassComplete';
import { subscribeDeviceFinish, withDeviceFinish } from './deviceFinishedClass';

export interface MarkClassCompleteOfferProps {
  classIds: readonly (string | undefined)[];
  statusCounts: { pending: number; completed: number } | undefined;
  canManage: boolean;
  replication: RingsideReplication;
  refresh: () => Promise<void>;
  /** Changes whenever the list re-reads (its `classInfo`), so the class rows are read again. */
  version: unknown;
}

type ClassRow = ClassCompletionFields & { finishedOnDevice?: true };

function useClassRows(classIds: readonly string[], version: unknown) {
  const key = classIds.join(',');
  const [rows, setRows] = useState<{ key: string; classes: (ClassRow | null)[] }>({
    key: '',
    classes: [],
  });
  const [reads, setReads] = useState(0);
  useEffect(() => subscribeDeviceFinish(() => setReads(n => n + 1)), []);
  useEffect(() => {
    let cancelled = false;
    void Promise.all(
      key.split(',').map(id =>
        replicatedClassesTable
          .getClassById(id)
          .then(cls => cls && withDeviceFinish(cls))
          .catch(() => null)
      )
    ).then(classes => {
      if (!cancelled) setRows({ key, classes });
    });
    return () => {
      cancelled = true;
    };
  }, [key, version, reads]);
  return {
    classes: rows.key === key ? rows.classes : classIds.map(() => null),
    reread: () => setReads(n => n + 1),
  };
}

export function MarkClassCompleteOffer({
  classIds,
  statusCounts,
  canManage,
  replication,
  refresh,
  version,
}: MarkClassCompleteOfferProps) {
  const ids = classIds.filter((id): id is string => Boolean(id));
  const { classes, reread } = useClassRows(ids, version);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  if (!shouldOfferMarkComplete({ canManage, statusCounts, classes })) {
    // MYK9-3796: finished here, so there is nothing to tap; say why the class reads done.
    const finishedHere =
      canManage &&
      // The list's own count too, so the line never sits above a dog it still shows as pending.
      statusCounts?.pending === 0 &&
      classes.every(cls => cls && isClassCompleted(cls)) &&
      classes.some(cls => cls?.finishedOnDevice);
    if (!finishedHere) return null;
    return (
      <div
        data-testid="class-completed-on-device"
        role="status"
        className="flex items-center gap-3 border-t border-border px-3 py-2 text-sm"
      >
        <CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
        Class completed. Scores still to send.
      </div>
    );
  }

  const markComplete = async () => {
    setBusy(true);
    setFailed(false);
    try {
      for (const [index, id] of ids.entries()) {
        const cls = classes[index];
        if (cls && !isClassCompleted(cls)) await replication.updateClassStatus(id, 'completed');
      }
      await refresh();
      reread();
    } catch (error) {
      logger.error('[at-show] mark class complete failed', 'at-show', { error: String(error) });
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      data-testid="mark-class-complete"
      className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border px-3 py-2 text-sm"
    >
      <CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
      <span className="min-w-0 flex-1" role={failed ? 'alert' : undefined}>
        {failed ? 'Could not mark the class complete. Try again.' : 'Every dog has a result.'}
      </span>
      <Button
        type="button"
        className="min-h-11"
        disabled={busy}
        onClick={() => void markComplete()}
      >
        Mark class complete
      </Button>
    </div>
  );
}
