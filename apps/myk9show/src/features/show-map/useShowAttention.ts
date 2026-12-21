import { useMemo } from 'react';

import {
  usePublishAttention,
  type PublishAttention,
} from '@/features/publishing/usePublishAttention';
import { getTrialTimezone } from '@/features/registries';
import type { WaitlistWaiting } from '@/features/waiting-for-you/waitlistWaiting';
import { useShowDeskData } from '@/pages/secretary/useShowDeskData';
import type { Show } from '@/types/show-types';

import { buildCockpitClassLabelResolver } from './cockpit/secretaryCockpitClassLabel';
import { attentionClassNames, type ShowAttention } from './showAttention';
import { useCombinedAttention } from './useCombinedAttention';
import { useShowDeskSnapshot } from './useShowDeskSnapshot';

/**
 * MYK9-3254: what is outstanding on this show, from the SAME reads and snapshot Show Desk builds
 * its strip from. The Needs attention page reads it for its list; the AttentionCountPublisher calls it to
 * publish the tab count, the same count the pages show. Always the whole show: no day, class or status filter applies here.
 * Call it only for a viewer who manages the show.
 */
/** The attention, plus each class's display name so a row can say which class it is about. */
export interface ShowAttentionView extends ShowAttention {
  /** A read behind the list is still on its way, so an empty list is not yet an all-clear. */
  pending: boolean;
  classNameById: ReadonlyMap<string, string>;
  /** The waitlist spot offer, answered on the Needs Attention page (it left Show Desk's strip). */
  waitlist: WaitlistWaiting | null;
  waitlistPending: boolean;
  trialLabelById: ReadonlyMap<string, string>;
  timeZone: string | null;
  /** MYK9-3285: what publishing still needs, listed first on the page. */
  publish: PublishAttention;
}

export function useShowAttention(show: Show): ShowAttentionView {
  const data = useShowDeskData(show.id);
  const { snapshot, waiting, waitlistPending, trialLabelById, readsPending, readsFailed } =
    useShowDeskSnapshot({
      show,
      trials: data.showMapTrials,
      classes: data.showClasses,
      entries: data.showMapEntries,
      canManageShow: true,
      putBackEntries: data.putBackEntries,
    });

  const publish = usePublishAttention({
    show,
    trials: data.showMapTrials,
    classes: data.showClasses,
    judges: data.judgesForChecks,
    enabled: true,
    scheduleUnread: !data.scheduleHasConfirmedSnapshot,
    scheduleFailed: !data.scheduleHasConfirmedSnapshot && !data.scheduleReadPending,
  });

  // Items built from an unread schedule or entries would read as a calm zero.
  const attention = useCombinedAttention({
    show,
    snapshot,
    waiting,
    publish,
    reads: {
      cockpitUnread:
        !data.scheduleHasConfirmedSnapshot || data.showEntriesLoading || !data.entriesKnown,
      stale: data.readsStale || readsFailed,
      incidentReportableCount: data.incidentsKnown ? data.incidentSummary.reportableCount : null,
      tasksOpenCount: data.tasksOpenCount,
      pending: data.readsPending || readsPending,
      resultsHistoryUnread: data.resultsHistoryUnread,
    },
  });
  const classNameById = useMemo(() => {
    const labelOf = buildCockpitClassLabelResolver(snapshot.classes);
    return attentionClassNames(snapshot.classes, labelOf, trialLabelById);
  }, [snapshot.classes, trialLabelById]);
  const timeZone = data.showMapTrials.length > 0 ? getTrialTimezone(data.showMapTrials[0]) : null;
  return useMemo(
    () => ({
      ...attention,
      classNameById,
      waitlist: waiting.waitlist,
      waitlistPending,
      trialLabelById,
      timeZone,
      publish,
    }),
    [attention, classNameById, publish, timeZone, trialLabelById, waiting.waitlist, waitlistPending]
  );
}
