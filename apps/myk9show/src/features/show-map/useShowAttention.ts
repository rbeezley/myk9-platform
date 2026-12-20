import { useMemo } from 'react';

import { useShowDeskData } from '@/pages/secretary/useShowDeskData';
import type { Show } from '@/types/show-types';

import { buildSecretaryCockpitModel } from './cockpit/secretaryCockpitModel';
import { buildShowAttention, type ShowAttention } from './showAttention';
import { usePublishShowAttentionLabel } from './showAttentionLabelStore';
import { useShowDeskSnapshot } from './useShowDeskSnapshot';

/**
 * MYK9-3254: what is outstanding on this show, from the SAME reads and snapshot Show Desk builds
 * its strip from. The Needs attention page calls this and publishes the tab count; Show Desk publishes the same
 * count from its own snapshot, so there is one count. Always the whole show: no day, class or status filter applies here.
 * Call it only for a viewer who manages the show.
 */
export function useShowAttention(show: Show): ShowAttention {
  const data = useShowDeskData(show.id);
  const { snapshot } = useShowDeskSnapshot({
    show,
    trials: data.showMapTrials,
    classes: data.showClasses,
    entries: data.showMapEntries,
    canManageShow: true,
    putBackEntries: data.putBackEntries,
  });

  // Items built from an unread schedule or entries would read as a calm zero.
  const cockpitUnread =
    !data.scheduleHasConfirmedSnapshot || data.showEntriesLoading || !data.entriesKnown;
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
        incidentReportableCount: data.incidentsKnown ? data.incidentSummary.reportableCount : null,
        tasksOpenCount: data.tasksOpenCount,
      }),
    [
      cockpitItems,
      cockpitUnread,
      data.incidentSummary.reportableCount,
      data.incidentsKnown,
      data.tasksOpenCount,
      show.id,
    ]
  );
  usePublishShowAttentionLabel(show.id, attention.countLabel);
  return attention;
}
