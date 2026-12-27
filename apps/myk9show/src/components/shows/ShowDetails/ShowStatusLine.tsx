import React from 'react';
import { ShowStatusPill } from '@/components/shows/ShowStatusPill';
import { plainStatusWord } from '@/components/shows/showStatusWords';
import { SHOW_STATUS_CONTROL_ANCHOR } from '@/features/show-workbench/publishReadiness';
import { PublishAttentionChip } from './PublishAttentionChip';
import type { Show } from '@/types/show-types';

/**
 * ONE status line under the show's title (MYK9-1282): "Published ▾ · premium list not yet
 * published". The status is still the publish/unpublish menu, and the publishing nudge still
 * opens the Details tab on the card that fixes it; they just read as one sentence instead of a
 * green pill beside an amber chip. The nudge shows on Show Desk; the cards it points at live on Details (MYK9-1683).
 */
export const ShowStatusLine: React.FC<{
  show: Show;
  canManageShow: boolean;
  showPublishing: boolean;
  onOpenPublishing: (anchor: string) => void;
  /** MYK9-2643: what blocks publishing is listed on Show Desk, not Details. */
  onSeeBlockers: () => void;
}> = ({ show, canManageShow, showPublishing, onOpenPublishing, onSeeBlockers }) => (
  <span
    id={SHOW_STATUS_CONTROL_ANCHOR}
    className="inline-flex max-w-full scroll-mt-20 flex-wrap items-center gap-x-1.5"
  >
    {/* A phone shows the plain word on the header's facts line instead (MYK9-3276). */}
    <span className={plainStatusWord(show.status) ? 'max-sm:hidden' : 'contents'}>
      <ShowStatusPill
        plain
        showId={show.id}
        status={show.status}
        clubId={show.clubId}
        onSeeBlockers={onSeeBlockers}
      />
    </span>
    {showPublishing && (
      <PublishAttentionChip
        showId={show.id}
        canManageShow={canManageShow}
        onOpen={onOpenPublishing}
      />
    )}
  </span>
);
