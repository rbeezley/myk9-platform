import React from 'react';
import { Copy } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useWizardStore } from '@/store/wizardStore';
import { useShowStore } from '@/store/showStore';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { cloneKeepsVenue } from './cloneFromShow';

/**
 * Review's "Copied from" card (MYK9-3271): a cloned new show says what it took from the show the
 * secretary chose, and what is copied once she saves (copyCloneShowSettings). Hidden for a show
 * that was not cloned and for every edit of an existing show.
 */
export const ReviewCloneCopy: React.FC = () => {
  const sourceShowId = useWizardStore(state =>
    state.editBaselineJudgeIds === null ? (state.cloneSourceShowId ?? null) : null
  );
  const show = useWizardStore(state => state.show);
  // Offline the new show is not on the server yet, so the save copies none of these.
  const online = useIsOnline();
  const source = useShowStore(state =>
    state.shows.find(candidate => candidate.id === sourceShowId)
  );
  if (!sourceShowId) return null;

  // The list copy can lag the replica; without the source the Wi-Fi rule is only stated.
  const wifiDropped =
    source !== undefined &&
    !cloneKeepsVenue(
      { club_id: source.clubId ?? '', location: source.location ?? null },
      { clubId: show.clubId, location: show.location }
    );
  const sameClub = source === undefined || source.clubId === show.clubId;
  // Only a pin the clone brought, not one she placed by hand afterwards.
  const pinned =
    show.latitude !== null &&
    show.latitude === source?.latitude &&
    show.longitude === source?.longitude;

  return (
    <Card data-testid="review-clone-copy">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Copy className="h-5 w-5 shrink-0" />
          Copied from {source?.name || 'the show you cloned'}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        {pinned && <p>Venue map pin: copied with the venue.</p>}
        <p>
          {online
            ? 'When you save, these settings are also copied:'
            : 'You are offline, so saving now will not copy these settings. Save online to copy them, or set them afterwards:'}
        </p>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            {wifiDropped
              ? 'Venue Wi-Fi: not copied, because this show is at a different venue or club.'
              : 'Venue Wi-Fi, when the venue is the same'}
          </li>
          <li>
            {sameClub
              ? "Withdrawal policy (not its cutoff date; check its wording for last year's dates)"
              : 'Withdrawal policy: not copied, because this show is for another club.'}
          </li>
          <li>
            Day-of entries, if this show's entry close allows them (not the early discount date)
          </li>
          <li>Class change switches</li>
          <li>Self check-in and results privacy</li>
          <li>
            The &quot;This show uses&quot; switches, except &quot;We publish our own premium
            list&quot;
          </li>
          <li>The club waivers it requires</li>
        </ul>
        <p className="text-muted-foreground">
          Change any of them afterwards in Edit show, Venue, rules &amp; features.
        </p>
      </CardContent>
    </Card>
  );
};
