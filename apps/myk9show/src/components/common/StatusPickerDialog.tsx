import { useMemo } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { ArmbandBadge } from '@/components/common/ArmbandBadge';
import { cn } from '@/lib/utils';
import type { CheckInStatus } from '@myk9/core';
import { EXHIBITOR_ALLOWED_STATUSES, CHECKIN_STATUSES } from '@myk9/core';
import { StatusIcon, getStatusDescriptor } from '@/components/status';
import { getCheckInStatusMetadata } from '@/types/check-in-types';

interface StatusPickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entry: {
    entryId: string;
    armband: string;
    dogName: string;
    handlerName: string;
  };
  currentStatus: CheckInStatus;
  onStatusChange: (entryId: string, newStatus: CheckInStatus) => void;
  isStaff: boolean;
  disabled?: boolean;
  /** Narrows the choices further, e.g. the Check-in desk's three (MYK9-1736). */
  allowedStatuses?: readonly CheckInStatus[];
  /** Caller wording for a status, where the shared label would mislead in context. */
  labels?: Partial<Record<CheckInStatus, string>>;
}

export function StatusPickerDialog({
  open,
  onOpenChange,
  entry,
  currentStatus,
  onStatusChange,
  isStaff,
  disabled,
  allowedStatuses,
  labels,
}: StatusPickerDialogProps) {
  const visibleStatuses =
    allowedStatuses ?? (isStaff ? CHECKIN_STATUSES : EXHIBITOR_ALLOWED_STATUSES);

  const statuses = useMemo(
    () => CHECKIN_STATUSES.filter(status => visibleStatuses.includes(status)),
    [visibleStatuses]
  );

  function handlePick(status: CheckInStatus) {
    onStatusChange(entry.entryId, status);
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="flex items-center gap-3">
            <ArmbandBadge armband={entry.armband} className="h-11 min-w-11 rounded-lg text-base" />
            <div className="min-w-0">
              <DialogTitle className="text-base truncate">{entry.dogName}</DialogTitle>
              <DialogDescription className="text-sm break-words">
                {entry.handlerName}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {disabled ? (
          <div className="py-6 text-center text-sm text-muted-foreground">
            Self check-in is disabled for this class. Please check in at the secretary table.
          </div>
        ) : (
          <div
            className={cn('grid gap-2 pt-2', statuses.length > 3 ? 'grid-cols-2' : 'grid-cols-1')}
          >
            {statuses.map(status => {
              const descriptor = getStatusDescriptor('entry', status);
              const metadata = getCheckInStatusMetadata(status);
              const isActive = status === currentStatus;

              return (
                <button
                  key={status}
                  type="button"
                  onClick={() => handlePick(status)}
                  className={cn(
                    'flex items-start gap-3 p-3 rounded-lg border text-left transition-colors',
                    'hover:bg-accent/50',
                    isActive ? 'ring-2 ring-primary border-primary bg-accent/30' : 'border-border'
                  )}
                >
                  <div className="shrink-0 size-9 rounded-full bg-muted/40 flex items-center justify-center mt-0.5">
                    <StatusIcon family="entry" status={status} decorative size="lg" />
                  </div>
                  <div className="min-w-0">
                    <div className="font-semibold text-sm">
                      {labels?.[status] ?? descriptor.label}
                    </div>
                    <div className="text-xs text-muted-foreground leading-tight">
                      {metadata.description}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
