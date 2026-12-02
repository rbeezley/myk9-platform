/**
 * Show Desk max-time gate (MYK9-2700). A judge-set class with no saved max time
 * asks for it before the first score, as ringside does (MYK9-1099): the same
 * MaxTimeDialog, which saves through the class replica. Anyone the ringside gate
 * does not ask (not a judge or admin, or a judge confirmed unassigned) is never held.
 */
import { useCallback, useEffect, useState } from 'react';
import { MaxTimeDialog } from '@/features/at-show/slots/MaxTimeDialog';
import { useLiveClasses } from '@/features/at-show/useLiveClasses';
import { useMaxTimeGate } from '@/features/at-show/useMaxTimeGate';
import { useRingsideEffectiveRole } from '@/features/at-show/useRingsideEffectiveRole';
import { scoresheetKeyForClass } from './types';

/** AKC Scent Work and ASCA time each area against its own max (as the entry list does). */
function usePerAreaTimes(trialId: string | undefined, className: string | undefined): boolean {
  const [result, setResult] = useState<{ key: string; perArea: boolean } | null>(null);
  const key = `${trialId ?? ''}|${className ?? ''}`;
  useEffect(() => {
    if (!trialId || !className) return;
    let cancelled = false;
    scoresheetKeyForClass(trialId, className)
      .then(sheet => {
        if (cancelled) return;
        setResult({
          key,
          perArea: sheet === 'AKC_SCENT_WORK' || sheet === 'ASCA_SCENT_DETECTION',
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [trialId, className, key]);
  return result?.key === key && result.perArea;
}

export function useDeskMaxTimeGate(
  classId: string | undefined,
  showId: string | undefined,
  ready: boolean
) {
  const { showRole, hasPermission } = useRingsideEffectiveRole(showId);
  const [open, setOpen] = useState(false);
  const [required, setRequired] = useState(false);
  const { blocking } = useMaxTimeGate({
    classIds: classId ? [classId] : [],
    ready,
    canSetMaxTime: hasPermission('canManageClasses'),
    showRole,
    setMaxTimeDialogOpen: setOpen,
    setMaxTimeRequiredWarning: setRequired,
  });
  const live = useLiveClasses(classId ? [classId] : [])?.[0];
  const perAreaTimes = usePerAreaTimes(live?.trialId, live?.name);
  const close = useCallback(() => {
    setOpen(false);
    setRequired(false);
  }, []);
  const reopen = useCallback(() => {
    setRequired(true);
    setOpen(true);
  }, []);

  const dialog =
    blocking && live ? (
      <MaxTimeDialog
        isOpen={open}
        onClose={close}
        showWarning={required}
        classData={{
          id: live.id,
          element: live.element ?? '',
          level: live.level ?? '',
          class_name: live.name,
          per_area_times: perAreaTimes,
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

  return { blocking, dialog, reopen };
}
