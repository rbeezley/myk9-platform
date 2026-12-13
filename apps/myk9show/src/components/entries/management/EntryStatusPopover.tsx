import { useId, useState, type ReactNode } from 'react';
import { Check, ChevronDown, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { StatusIcon, getStatusDescriptor } from '@/components/status';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { EntryStatus } from '@/types/show-registration-types';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { resolveEntryStatusActions, type EntryStatusActionDefinition } from './entryActions';
import { getEntryStatusStateLabel } from './reviewStateLabels';
import { getStatusActionHelp } from './entryVerbHelp';
import { SENT_WHEN_ONLINE } from '@/lib/offlineCopy';
import { isPullBlockedByResult, pullBlockedByResultNote } from './checkInDesk/deskEditable';
import { usePullAwareStatusChange } from './entryPull';
import { getClosedShowStatusBlock } from '@/features/show-map/closedShowEntryBlock';
import { useIsShowClosedForEntries } from './ClosedShowEntryContext';
import { REVERT_CANCELLED, useScoredRevertGuard } from './useScoredRevertGuard';

interface EntryStatusPopoverProps {
  entry: EntryManagementEntry;
  entryClassName: string;
  /** "Mon, Oct 12 · Trial 7": which day's run of the class this chip changes. Empty when unknown. */
  trialLabel?: string;
  onStatusChange: (
    entryId: string,
    status: EntryStatus
  ) => void | boolean | Promise<boolean | void>;
  additionalContent?: ReactNode;
}

export function EntryStatusPopover({
  entry,
  entryClassName,
  trialLabel,
  onStatusChange,
  additionalContent,
}: EntryStatusPopoverProps) {
  const [open, setOpen] = useState(false);
  const isShowClosed = useIsShowClosedForEntries();
  const helpIdPrefix = useId();
  const [pendingActionId, setPendingActionId] = useState<string | null>(null);
  const [failedAction, setFailedAction] = useState<EntryStatusActionDefinition | null>(null);
  const [queuedOffline, setQueuedOffline] = useState(false);
  const { guardedOnStatusChange, dialog: revertGuardDialog } = useScoredRevertGuard(
    entry.entryStatus,
    { isScored: entry.isScored, resultStatus: entry.resultStatus },
    usePullAwareStatusChange(entry, onStatusChange)
  );
  const actions = resolveEntryStatusActions(entry, { onStatusChange });
  const currentStatusLabel = getEntryStatusStateLabel(entry.entryStatus);

  const runAction = async (action: EntryStatusActionDefinition) => {
    setOpen(false);
    setPendingActionId(action.id);
    setFailedAction(null);
    setQueuedOffline(false);
    const offline = typeof navigator !== 'undefined' && !navigator.onLine;

    try {
      const result = await guardedOnStatusChange(entry.id, action.statusTarget);
      if (result === REVERT_CANCELLED) {
        // Dialog was dismissed — silent no-op, no toast and no failure UI.
        return;
      }
      if (result === false) {
        setFailedAction(action);
        return;
      }
      setQueuedOffline(offline);
    } catch {
      setFailedAction(action);
    } finally {
      setPendingActionId(null);
    }
  };

  const isPending = pendingActionId !== null;
  // The trigger's VISIBLE text, read from the same source StatusBadge renders
  // from, so the accessible name below can contain it verbatim (WCAG 2.5.3).
  const visibleStatusLabel = getStatusDescriptor('entry', entry.entryStatus).label;

  return (
    <div className="flex flex-col gap-0.5">
      <Popover open={open} onOpenChange={nextOpen => !isPending && setOpen(nextOpen)}>
        <PopoverTrigger asChild nativeButton>
          <button
            type="button"
            disabled={isPending || actions.length === 0}
            aria-busy={isPending}
            className={cn(
              'inline-flex min-h-11 min-w-11 items-center justify-start gap-1 rounded-md px-1 transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-wait disabled:opacity-70'
            )}
            aria-label={`${visibleStatusLabel}, change entry status for ${entry.dogName} in ${entryClassName}${trialLabel ? `, ${trialLabel}` : ''}`}
          >
            {/* MYK9-2970: plain icon and text, not a pill. */}
            <span className="inline-flex items-center gap-1.5 text-sm font-medium">
              <StatusIcon family="entry" status={entry.entryStatus} size="sm" decorative />
              <span>{visibleStatusLabel}</span>
            </span>
            {isPending ? (
              <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-hidden />
            ) : (
              <ChevronDown className="h-3 w-3 text-muted-foreground" aria-hidden />
            )}
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-64 p-2" role="menu">
          <p className="px-2 pb-1 text-sm font-semibold">Change status</p>
          <div
            role="menuitem"
            aria-disabled="true"
            className="flex min-h-11 w-full cursor-default items-center gap-2 rounded-md px-2 text-left text-sm text-muted-foreground"
          >
            <StatusIcon family="entry" status={entry.entryStatus} size="sm" decorative />
            <span>{currentStatusLabel} (current)</span>
            <Check className="ml-auto h-4 w-4" aria-hidden />
          </div>
          {actions.map(action => {
            const help = getStatusActionHelp(action.id);
            const helpId = `${helpIdPrefix}-${action.id}`;
            // A closed show refuses Accept and Back to pending (MYK9-2622): the reason replaces the help.
            const blockedReason = getClosedShowStatusBlock(isShowClosed, action.statusTarget);
            const shownHelp = blockedReason ?? help;
            return (
              <button
                key={action.id}
                type="button"
                role="menuitem"
                aria-labelledby={shownHelp ? `${helpId}-label` : undefined}
                aria-describedby={shownHelp ? helpId : undefined}
                disabled={blockedReason !== null}
                className={cn(
                  'flex min-h-11 w-full gap-2 rounded-md px-2 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-transparent',
                  shownHelp ? 'items-start py-1.5' : 'items-center'
                )}
                onClick={() => void runAction(action)}
              >
                <span className={shownHelp ? 'mt-0.5' : undefined}>
                  <StatusIcon family="entry" status={action.statusTarget} size="sm" decorative />
                </span>
                <span className="flex min-w-0 flex-col">
                  <span id={shownHelp ? `${helpId}-label` : undefined}>
                    {typeof action.label === 'function' ? action.label(entry) : action.label}
                  </span>
                  {shownHelp && (
                    <span id={helpId} className="text-xs text-muted-foreground">
                      {shownHelp}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
          {isPullBlockedByResult(entry) && (
            <p className="px-2 pt-1 text-xs text-muted-foreground">
              {pullBlockedByResultNote(entry.dogName, entryClassName)}
            </p>
          )}
          {additionalContent && (
            <div
              className="mt-2 border-t pt-2"
              onClick={event => {
                if ((event.target as HTMLElement).closest('[data-status-popover-action]')) {
                  setOpen(false);
                }
              }}
            >
              {additionalContent}
            </div>
          )}
        </PopoverContent>
      </Popover>

      {queuedOffline && (
        <span role="status" className="text-xs text-muted-foreground">
          Status change saved on this device. It {SENT_WHEN_ONLINE}.
        </span>
      )}
      {failedAction && (
        <div role="alert" className="flex items-center gap-2 text-xs text-destructive">
          <span>Couldn&apos;t update status.</span>
          <button
            type="button"
            className="min-h-11 rounded px-2 font-semibold underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => void runAction(failedAction)}
            aria-label="Try status update again"
          >
            Try again
          </button>
        </div>
      )}

      {revertGuardDialog}
    </div>
  );
}
