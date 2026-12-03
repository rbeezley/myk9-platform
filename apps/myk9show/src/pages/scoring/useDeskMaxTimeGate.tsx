/**
 * Show Desk max-time gate (MYK9-2700). A judge-set class with no saved max time
 * asks for it before the first score, as ringside does (MYK9-1099): the same
 * MaxTimeDialog, which saves through the class replica. Anyone the ringside gate
 * does not ask (not a judge or admin, or a judge confirmed unassigned) is never held.
 */
import { useCallback, useState } from 'react';
import { MaxTimeDialog } from '@/features/at-show/slots/MaxTimeDialog';
import { usePerAreaMaxTimes } from '@/features/at-show/usePerAreaMaxTimes';
import { useMaxTimeGate } from '@/features/at-show/useMaxTimeGate';
import { useRingsideEffectiveRole } from '@/features/at-show/useRingsideEffectiveRole';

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
  const lookup = usePerAreaMaxTimes(
    live?.trialId,
    live?.name,
    blocking,
    attempt,
    // A loaded class with no count is one area, as the scoresheet and the form read it.
    live ? (live.areaCount ?? 1) : undefined
  );
  const lookupFailed = lookup.status === 'failed';
  // Set max time cannot open yet: the class's show details have not reached this device.
  const lookupPending = blocking && !!live && lookup.status === 'pending';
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

  return { blocking, dialog, reopen, lookupFailed, lookupPending };
}
