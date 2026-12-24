import type { EntryStatusInfo } from '@/utils/entryStatusUtils';

/**
 * A show back in draft takes no new entry from someone who does not manage it, though an entrant
 * can still open it (MYK9-3434). A manager keeps the window's own status, which their preview shows.
 */
export function withHiddenShowStatus(
  status: EntryStatusInfo,
  showStatus: string | null | undefined,
  canManageShow: boolean
): EntryStatusInfo {
  if (showStatus !== 'draft' || canManageShow) return status;
  return {
    status: 'window_unknown',
    label: 'Not published',
    description: 'This show is not published right now, so it cannot be entered.',
    canEnter: false,
  };
}
