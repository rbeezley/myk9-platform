/**
 * What a show holds besides entries, listed in its row on My Shows (MYK9-3433 step 5): its
 * wait-list places, then its draw entries.
 *
 * @module MyEntriesPage/modules/ShowStandings
 */

import { DrawRequestLines } from './DrawRequestLines';
import type { StandingShow } from './standingShows';
import type { WaitlistActions } from './useWaitlistActions';
import { WaitlistPlaces } from './WaitlistPlaces';

interface ShowStandingsProps {
  show: StandingShow;
  waitlistActions: WaitlistActions | undefined;
  exhibitorId: string | undefined;
}

export function ShowStandings({ show, waitlistActions, exhibitorId }: ShowStandingsProps) {
  return (
    <div className="space-y-2">
      {waitlistActions && <WaitlistPlaces places={show.places} actions={waitlistActions} />}
      <DrawRequestLines lines={show.drawLines} exhibitorId={exhibitorId} />
    </div>
  );
}
