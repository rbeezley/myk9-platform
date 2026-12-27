import React from 'react';
import { ShowPresenceStack } from '@/features/show-presence/ShowPresenceStack';
import { LiveUpdateIndicator } from '@/features/show-live-sync/LiveUpdateIndicator';
import { OfflineReadyBadge } from '@/features/offline-readiness/OfflineReadyBadge';
import { useSyncNote } from '@/components/shows/ShowDetails/ShowSyncStatus';
import { useShowTrials } from '@/hooks/queries/useShowTrials';
import { getTrialTimezone } from '@/features/registries';
import {
  hasKnownOfflineWindowInputs,
  isInOfflinePromptWindow,
  OFFLINE_AUTO_SAVE_LEAD_DAYS,
} from '@/features/offline-readiness/offlinePromptWindow';
import { useAuthContext } from '@/hooks/useAuthContext';
import type { Show } from '@/types/show-types';

/**
 * The device line (offline copy plus "All changes saved", one sentence and one action), live
 * status and presence. The show's own status (the pill and the publishing nudge) is one line
 * under the title instead (`ShowStatusLine`, MYK9-1282), visually separate from the device.
 */
export const ShowHeaderControls: React.FC<{ show: Show }> = ({ show }) => {
  const note = useSyncNote();
  const { data: trials } = useShowTrials(show.id);
  // Unknown timezone (trials not read yet) leaves the helper in the window: fail toward the prompt.
  const windowInput = {
    firstDay: show.startDate,
    lastDay: show.endDate,
    timeZone: trials?.[0] ? getTrialTimezone(trials[0]) : null,
  };
  const now = new Date();
  const inPromptWindow = isInOfflinePromptWindow({ ...windowInput, now });
  // MYK9-3668: saving by itself starts earlier than the amber prompt does.
  const inAutoSaveWindow = isInOfflinePromptWindow({
    ...windowInput,
    now,
    leadDays: OFFLINE_AUTO_SAVE_LEAD_DAYS,
  });
  // Auto-save only on KNOWN dates and timezone: the window helper fails open while trials load,
  // and a show months away must never be saved on that guess (MYK9-1994). The key names the user,
  // this sign-in and the show, so one attempt covers the page session and a new sign-in restores.
  const { user } = useAuthContext();
  const datesKnown = hasKnownOfflineWindowInputs(windowInput);
  const autoSaveKey =
    datesKnown && inAutoSaveWindow && user && !user.is_anonymous
      ? `${user.id}:${user.last_sign_in_at ?? ''}:${show.id}`
      : undefined;
  return (
    <>
      {/* Offline readiness and "Save for show day" (MYK9-957: was on Show Day). */}
      <OfflineReadyBadge
        showId={show.id}
        note={note.label}
        noteNeedsAttention={note.needsAttention}
        allSaved={note.allSaved}
        quietWhenSaved
        inPromptWindow={inPromptWindow}
        autoSaveKey={autoSaveKey}
      />
      {/* A phone's name row has no room for the freshness line beside "Saved" (MYK9-3428). */}
      <span className="max-sm:sr-only">
        <LiveUpdateIndicator />
      </span>
      <ShowPresenceStack excludeViewer />
    </>
  );
};
