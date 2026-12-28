import { ChevronDown } from 'lucide-react';
import { CHECKIN_STATUSES } from '@myk9/core';
import { CheckInStatusIndicator } from '@/components/common/CheckInStatusIndicator';
import { getStatusDescriptor } from '@/components/status';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { EntryClass, EntryManagementEntry } from '@/types/entry-management-types';
import type { EntryListCardProps } from './EntryListCard.types';

interface EntryClassCheckInMenuProps {
  entry: EntryManagementEntry;
  cls: EntryClass;
  trialLabel: string | null | undefined;
  onCheckInStatusChange: EntryListCardProps['onCheckInStatusChange'];
}

/** One class line's check-in status: plain text with a menu of statuses (MYK9-2970: no box). */
export function EntryClassCheckInMenu({
  entry,
  cls,
  trialLabel,
  onCheckInStatusChange,
}: EntryClassCheckInMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded px-1.5 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={`${getStatusDescriptor('entry', cls.checkInStatus || 'no-status').label}, change check-in status for ${entry.dogName} in ${cls.name}${trialLabel ? `, ${trialLabel}` : ''}`}
        >
          <CheckInStatusIndicator
            status={cls.checkInStatus || 'no-status'}
            size="sm"
            showLabel={true}
            showTooltip={false}
            className="border-transparent bg-transparent px-0"
          />
          <ChevronDown className="h-3 w-3 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {/* A dog is finished by its score or absence, never by hand (MYK9-3706). */}
        {CHECKIN_STATUSES.filter(status => status !== 'completed').map(status => (
          <DropdownMenuItem key={status} onClick={() => onCheckInStatusChange(entry, cls, status)}>
            {getStatusDescriptor('entry', status).label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
