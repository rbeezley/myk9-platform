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
import { buildSecretaryCockpitModel } from './cockpit/secretaryCockpitModel';
import { attentionClassNames, buildShowAttention, type ShowAttention } from './showAttention';
import { waitingSourcesUnread } from './showDeskWaitingSignals';
import { usePublishShowAttentionLabel } from './showAttentionLabelStore';
import { useShowDeskSnapshot } from './useShowDeskSnapshot';

/**
 * MYK9-3254: what is outstanding on this show, from the SAME reads and snapshot Show Desk builds
 * its strip from. The Needs attention page calls this and publishes the tab count; Show Desk publishes the same
 * count from its own snapshot, so there is one count. Always the whole show: no day, class or status filter applies here.
 * Call it only for a viewer who manages the show.
 */
/** The attention, plus each class's display name so a row can say which class it is about. */
export interface ShowAttentionView extends ShowAttention {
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
  const { snapshot, waiting, waitlistPending, trialLabelById } = useShowDeskSnapshot({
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
    judges: data.judgeRosterCurrent ? data.effectiveJudges : undefined,
    enabled: true,
    scheduleUnread: !data.scheduleHasConfirmedSnapshot,
  });

  // Items built from an unread schedule or entries would read as a calm zero.
  const cockpitUnread =
    !data.scheduleHasConfirmedSnapshot || data.showEntriesLoading || !data.entriesKnown;
  const waitingPartial = waitingSourcesUnread(waiting) || data.readsStale;
  const cockpitItems = useMemo(
    () => buildSecretaryCockpitModel(snapshot, {}).attention.all,
    [snapshot]
  );

  const attention = useMemo(
    () =>
      buildShowAttention({
        showId: show.id,
        cockpitItems,
        cockpitUnread,
        cockpitPartial: waitingPartial,
        independentItems: snapshot.administrativeAttention,
        incidentReportableCount: data.incidentsKnown ? data.incidentSummary.reportableCount : null,
        tasksOpenCount: data.tasksOpenCount,
        publishCount: publish.count,
        publishUnread: publish.unread,
      }),
    [
      publish.count,
      publish.unread,
      cockpitItems,
      cockpitUnread,
      waitingPartial,
      snapshot.administrativeAttention,
      data.incidentSummary.reportableCount,
      data.incidentsKnown,
      data.tasksOpenCount,
      show.id,
    ]
  );
  usePublishShowAttentionLabel(show.id, attention.countLabel);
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
