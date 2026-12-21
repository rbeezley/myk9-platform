import { useMemo } from 'react';

import type { PublishAttention } from '@/features/publishing/usePublishAttention';
import type { Show } from '@/types/show-types';

import { buildSecretaryCockpitModel } from './cockpit/secretaryCockpitModel';
import type { SecretaryCockpitSnapshot } from './cockpit/secretaryCockpitTypes';
import { combineAttentionReads } from './attentionReadState';
import { buildShowAttention, type ShowAttention } from './showAttention';
import { waitingSourcesUnread, type ShowDeskWaitingInput } from './showDeskWaitingSignals';
import { usePublishShowAttentionLabel } from './showAttentionLabelStore';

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
}

/**
 * MYK9-3254: the ONE place the tab count is assembled (and, for the shell's publisher, published).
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
  publishLabel,
}: {
  show: Show;
  snapshot: SecretaryCockpitSnapshot;
  waiting: ShowDeskWaitingInput;
  publish: PublishAttention;
  reads: AttentionReads;
  /**
   * Whether this caller publishes the tab count. Exactly one place does per page: the shell's
   * `AttentionCountPublisher`, which stands apart from the page body, so a body that does not mount
   * (a failed schedule, an unavailable desk) cannot leave the tab without a count.
   */
  publishLabel: boolean;
}): ShowAttention {
  const cockpitItems = useMemo(
    () => buildSecretaryCockpitModel(snapshot, {}).attention.all,
    [snapshot]
  );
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
      }),
    [
      cockpitItems,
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
    publish.registryChecking ? 'pending' : 'ready',
    publish.required.state === 'checking' ? 'pending' : 'ready',
  ]);
  usePublishShowAttentionLabel(show.id, publishLabel && !pending ? attention.countLabel : null);
  return attention;
}
