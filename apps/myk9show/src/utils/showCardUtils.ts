import type { Show } from '@/types/show-types';
import type { EntryStatus } from '@/utils/entryStatusUtils';
import { showDateRangeStatus } from '@/utils/date-format';

export type ShowCardStatus =
  'upcoming' | 'accepting' | 'closing_soon' | 'in_progress' | 'completed' | 'closed';

export function getShowCardStatus(show: Show, entryStatus: EntryStatus): ShowCardStatus {
  const dateStatus = showDateRangeStatus(show.startDate, show.endDate);

  if (dateStatus === 'past') return 'completed';
  if (dateStatus === 'active') return 'in_progress';

  switch (entryStatus) {
    case 'accepting':
    case 'closing_soon':
    case 'closed':
      return entryStatus;
    case 'cancelled':
      return 'closed';
    // 'upcoming' is the SHOW's date status (it has not started), not a claim
    // about entries; the entry badge beside it carries that.
    case 'not_yet_open':
    case 'submitted':
    case 'setup_incomplete':
    case 'window_unknown':
      return 'upcoming';
    default:
      return unknownEntryStatus(entryStatus);
  }
}

function unknownEntryStatus(entryStatus: never): ShowCardStatus {
  void entryStatus;
  return 'upcoming';
}

export function computeShowProgress(show: Show): { totalTrials: number; scoredTrials: number } {
  const totalTrials = show.trials?.length ?? 0;
  const scoredTrials =
    show.trials?.filter(t => t.status?.toLowerCase() === 'completed').length ?? 0;
  return { totalTrials, scoredTrials };
}

/** Count user entries for a specific show */
export function countUserEntries(
  showId: string,
  entries: Array<{ showId?: string; show_id?: string }>
): number {
  return entries.filter(e => e.showId === showId || e.show_id === showId).length;
}

/** Tailwind classes for DateCircle border and month text by status */
export const STATUS_STYLES: Record<
  ShowCardStatus,
  { border: string; monthText: string; badgeBg: string }
> = {
  upcoming: {
    border: 'border-border/30',
    monthText: 'text-muted-foreground',
    badgeBg: 'bg-muted/30',
  },
  accepting: {
    border: 'border-primary',
    monthText: 'text-primary',
    badgeBg: 'bg-primary/10',
  },
  closing_soon: {
    border: 'border-warning',
    monthText: 'text-warning',
    badgeBg: 'bg-warning/10',
  },
  in_progress: {
    border: 'border-primary',
    monthText: 'text-primary',
    badgeBg: 'bg-primary/10',
  },
  completed: {
    border: 'border-border/30',
    monthText: 'text-muted-foreground',
    badgeBg: 'bg-muted/20',
  },
  closed: {
    border: 'border-border/20',
    monthText: 'text-muted-foreground',
    badgeBg: 'bg-muted/10',
  },
};
