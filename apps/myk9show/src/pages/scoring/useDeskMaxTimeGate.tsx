/**
 * Show Desk max-time gate (MYK9-2700). A judge-set class with no saved max time
 * asks for it before the first score, as ringside does (MYK9-1099): the same
 * MaxTimeDialog, which saves through the class replica. Anyone the ringside gate
 * does not ask (not a judge or admin, or a judge confirmed unassigned) is never held.
 */
import { useCallback, useEffect, useState } from 'react';
import { MaxTimeDialog } from '@/features/at-show/slots/MaxTimeDialog';
import { useMaxTimeGate } from '@/features/at-show/useMaxTimeGate';
import { useRingsideEffectiveRole } from '@/features/at-show/useRingsideEffectiveRole';
import { scoresheetKeyForClass } from './types';

type PerAreaLookup = { status: 'pending' | 'failed' } | { status: 'ready'; perArea: boolean };

/**
 * AKC Scent Work and ASCA time each area against its own max (as the entry list does).
 * The form fixes its inputs when it opens, so the dialog waits for this to be ready.
 */
function usePerAreaTimes(
  trialId: string | undefined,
  className: string | undefined,
  attempt: number
): PerAreaLookup {
  const key = `${trialId ?? ''}|${className ?? ''}|${attempt}`;
  const [result, setResult] = useState<({ key: string } & PerAreaLookup) | null>(null);
  useEffect(() => {
    if (!trialId || !className) return;
    let cancelled = false;
    scoresheetKeyForClass(trialId, className)
      .then(sheet => {
        if (cancelled) return;
        setResult({
          key,
          status: 'ready',
          perArea: sheet === 'AKC_SCENT_WORK' || sheet === 'ASCA_SCENT_DETECTION',
        });
      })
      .catch(() => {
        if (!cancelled) setResult({ key, status: 'failed' });
      });
    return () => {
      cancelled = true;
    };
  }, [trialId, className, key]);
  return result?.key === key ? result : { status: 'pending' };
}

export function useDeskMaxTimeGate(
  classId: string | undefined,
  showId: string | undefined,
  ready: boolean
) {
  const { showRole, hasPermission } = useRingsideEffectiveRole(showId);
  const [open, setOpen] = useState(false);
  const [required, setRequired] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // The gate's own read of the class also fills the dialog, so one snapshot decides both.
  const { blocking, classes } = useMaxTimeGate({
    classIds: classId ? [classId] : [],
    ready,
    canSetMaxTime: hasPermission('canManageClasses'),
    showRole,
    setMaxTimeDialogOpen: setOpen,
    setMaxTimeRequiredWarning: setRequired,
  });
  const live = classes?.[0];
  const lookup = usePerAreaTimes(live?.trialId, live?.name, attempt);
  const lookupFailed = lookup.status === 'failed';
  const close = useCallback(() => {
    setOpen(false);
    setRequired(false);
  }, []);
  const reopen = useCallback(() => {
    setRequired(true);
    setOpen(true);
    // Only a failed lookup is asked again; a ready one keeps its answer.
    if (lookupFailed) setAttempt(n => n + 1);
  }, [lookupFailed]);

  const dialog =
    blocking && live ? (
      <MaxTimeDialog
        isOpen={open && lookup.status === 'ready'}
        onClose={close}
        showWarning={required}
        classData={{
          id: live.id,
          element: live.element ?? '',
          level: live.level ?? '',
          class_name: live.name,
          per_area_times: lookup.status === 'ready' && lookup.perArea,
          ...(live.timeLimitSeconds != null ? { time_limit_seconds: live.timeLimitSeconds } : {}),
          ...(live.timeLimitArea2Seconds != null
            ? { time_limit_area2_seconds: live.timeLimitArea2Seconds }
            : {}),
          ...(live.timeLimitArea3Seconds != null
            ? { time_limit_area3_seconds: live.timeLimitArea3Seconds }
            : {}),
          ...(live.areaCount != null ? { area_count: live.areaCount } : {}),
        }}
      />
    ) : null;

  return { blocking, dialog, reopen, lookupFailed };
}
