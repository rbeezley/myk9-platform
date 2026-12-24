import { useMemo } from 'react';

import type { PublishAttention } from '@/features/publishing/usePublishAttention';
import type { Show } from '@/types/show-types';

import { buildSecretaryCockpitModel } from './cockpit/secretaryCockpitModel';
import type { SecretaryCockpitSnapshot } from './cockpit/secretaryCockpitTypes';
import { combineAttentionReads } from './attentionReadState';
import { buildShowAttention, type ShowAttention } from './showAttention';
import { waitingSourcesUnread, type ShowDeskWaitingInput } from './showDeskWaitingSignals';
import { usePublishShowAttentionLabel } from './showAttentionLabelStore';
import { useShowDraw } from './useShowDraw';

/** What a page read besides the snapshot, so every page that counts hands over the same facts. */
export interface AttentionReads {
  /** The schedule or entries are not confirmed, so the cockpit's own items cannot be built. */
  cockpitUnread: boolean;
  /** A read kept its rows but failed its last refresh: the count is a floor. */
  stale: boolean;
  /** Reportable plus urgent incidents; `null` when that read did not succeed. */
  incidentReportableCount: number | null;
  /** Open tasks; `null` when that read did not succeed. */
  tasksOpenCount: number | null;
  /** A read is still on its way (not failed, not paused offline). */
  pending: boolean;
  /**
   * The sent-results history is unread, so a class or trial already sent would read as still to
   * close out. Those items are left out (the count is a floor through `stale`), never invented.
   */
  resultsHistoryUnread?: boolean;
}

/** Closeout items that exist only because nothing says the results were already sent. */
function dependsOnSentResults(item: { id: string }): boolean {
  return (
    item.id === 'results-pending-closeout' ||
    item.id.startsWith('review-results:') ||
    item.id.startsWith('submit-final-results:')
  );
}

/**
 * MYK9-3254: the ONE place the tab count is assembled and published.
 * Show Desk, Needs Attention and the publisher all call it with the same snapshot and reads, so
 * the three cannot count differently. Nothing is published while a read is still on its way, so a
 * half-loaded floor ("1+") never flashes on the tab, and the tab keeps the last count for this
 * show meanwhile. Call it only for a viewer who manages the show.
 */
export function useCombinedAttention({
  show,
  snapshot,
  waiting,
  publish,
  reads,
}: {
  show: Show;
  snapshot: SecretaryCockpitSnapshot;
  waiting: ShowDeskWaitingInput;
  publish: PublishAttention;
  reads: AttentionReads;
}): ShowAttention & { pending: boolean } {
  const { due: drawDue, unread: drawUnread, pending: drawPending } = useShowDraw(show.id);
  const resultsHistoryUnread = reads.resultsHistoryUnread === true;
  const cockpitItems = useMemo(() => {
    const all = buildSecretaryCockpitModel(snapshot, {}).attention.all;
    return resultsHistoryUnread ? all.filter(item => !dependsOnSentResults(item)) : all;
  }, [resultsHistoryUnread, snapshot]);
  const partial = waitingSourcesUnread(waiting) || reads.stale;
  const attention = useMemo(
    () =>
      buildShowAttention({
        showId: show.id,
        cockpitItems,
        cockpitUnread: reads.cockpitUnread,
        cockpitPartial: partial,
        independentItems: snapshot.administrativeAttention,
        incidentReportableCount: reads.incidentReportableCount,
        tasksOpenCount: reads.tasksOpenCount,
        publishCount: publish.count,
        publishUnread: publish.unread,
        drawDue,
        drawUnread,
      }),
    [
      cockpitItems,
      drawDue,
      drawUnread,
      partial,
      publish.count,
      publish.unread,
      reads.cockpitUnread,
      reads.incidentReportableCount,
      reads.tasksOpenCount,
      show.id,
      snapshot.administrativeAttention,
    ]
  );
  // The publish checks report through the same rule as every other read behind the count.
  const { pending } = combineAttentionReads([
    reads.pending ? 'pending' : 'ready',
    drawPending ? 'pending' : 'ready',
    publish.registryChecking ? 'pending' : 'ready',
    publish.required.state === 'checking' ? 'pending' : 'ready',
  ]);
  usePublishShowAttentionLabel(show.id, !pending ? attention.countLabel : null);
  // A page that lists the items must not call a provisional list an all-clear either.
  return useMemo(() => ({ ...attention, pending }), [attention, pending]);
}
