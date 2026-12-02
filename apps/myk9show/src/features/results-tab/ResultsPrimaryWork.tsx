import type { ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { judgeSignOffWording } from '@/features/show-map/judgeSignOff';
import type { ResultsClassRow } from './buildResultsClassRows';
import { OFFLINE_COIN_FLIP_MESSAGE } from './CoinFlipDialog';
import { OFFLINE_RELEASE_REASON } from './releaseClassRow';

interface PrimaryWorkProps {
  row: ResultsClassRow;
  releasing: boolean;
  hiding: boolean;
  onRelease: () => void;
  online: boolean;
  onRecordCoinFlip: () => void;
  /** Why Release is held back on this tab right now (offline, scores still syncing), or null. */
  releaseBlockedReason: string | null;
  /** Why the saved check could not show here yet (class row unsynced or in conflict), or null. */
  verifyBlockedReason: string | null;
  /**
   * This class's own row still holds a change being sent (`useClassRowSyncState` 'waiting'). A
   * released class then shows a quiet saving state, not the stale-check warning: this device has
   * not yet learned the check the same release just saved (MYK9-2694).
   */
  classRowSending?: boolean | undefined;
  verifying: boolean;
}

export function PrimaryWork({
  row,
  releasing,
  hiding,
  onRelease,
  online,
  onRecordCoinFlip,
  releaseBlockedReason,
  verifyBlockedReason,
  classRowSending,
  verifying,
}: PrimaryWorkProps) {
  const { phase } = row;
  const noun = judgeSignOffWording(row.registryId).nextActionLabel.toLowerCase();
  let title: string;
  let body: string;
  let action: ReactNode = null;
  if (phase === 'not-started' || phase === 'in-ring') {
    title = phase === 'in-ring' ? 'Still in the ring' : 'Not started yet';
    body = `${row.scoredCount} of ${row.expectedCount} scored. Results are checked and released here once scoring is complete.`;
    // Starting and completing a class is Overview's work. Overview hands the class here once it
    // is complete, so this card says where the earlier steps happen and does not link back.
    action = (
      <p className="text-xs text-muted-foreground">
        This class is run and marked complete on Show Desk.
      </p>
    );
  } else if (phase === 'needs-coin-flip') {
    title = 'Record the coin flip';
    body =
      'Some dogs finished with the same score and time. Flip a coin, tell us who won, then check the scores.';
    action = (
      <div className="space-y-1">
        <Button
          type="button"
          className="min-h-11"
          disabled={!online || verifying || releasing || hiding}
          onClick={onRecordCoinFlip}
        >
          Record coin flip
        </Button>
        {!online && <p className="text-xs text-muted-foreground">{OFFLINE_COIN_FLIP_MESSAGE}</p>}
      </div>
    );
  } else if (
    phase === 'needs-checking' &&
    row.releasedAt &&
    row.statusCompleted &&
    online &&
    classRowSending
  ) {
    // The class row is still sending its own change, so the check it just saved cannot show yet.
    // Not the "scores were changed" warning and no Confirm button until the row settles. Online
    // only: offline nothing is sending, so the existing offline hint below stays (MYK9-2694).
    title = 'Saving the release';
    body = 'The results are released. This page updates when the save finishes.';
  } else if (phase === 'needs-checking') {
    const released = Boolean(row.releasedAt);
    // The server records a check only on a Completed class. Mark Class Complete is Overview's
    // action, so the hint says so rather than offering a second way to complete a class.
    const blocked = !row.statusCompleted
      ? null
      : !online
        ? OFFLINE_RELEASE_REASON
        : row.resultsCanonical === null
          ? 'Restart the app before these scores can be released'
          : (verifyBlockedReason ?? releaseBlockedReason);
    title = released ? 'Confirm the scores' : 'Release the results';
    body = released
      ? 'These results are already released. The scores were changed since they were last checked: look them over, then confirm.'
      : 'Look the scores over and fix anything that is off. Release saves the check and makes them visible to exhibitors.';
    action = row.statusCompleted ? (
      <div className="space-y-1">
        <Button
          type="button"
          className="min-h-11"
          disabled={verifying || releasing || hiding || blocked !== null}
          onClick={onRelease}
        >
          {verifying
            ? 'Saving…'
            : releasing
              ? 'Releasing…'
              : released
                ? 'Confirm scores'
                : 'Release results'}
        </Button>
        {blocked && <p className="text-xs text-muted-foreground">{blocked}</p>}
      </div>
    ) : (
      <div className="space-y-1">
        <p className="text-xs text-muted-foreground">
          The class is not marked complete, so the check cannot be saved yet. Mark it complete on
          Show Desk, then its scores can be checked here.
        </p>
      </div>
    );
  } else if (phase === 'ready-to-release') {
    title = 'Release the results';
    body = 'The scores are checked. Release makes them visible to exhibitors.';
    action = (
      <div className="space-y-1">
        <Button
          type="button"
          className="min-h-11"
          disabled={releasing || verifying || hiding || releaseBlockedReason !== null}
          onClick={onRelease}
        >
          {releasing ? 'Releasing…' : 'Release results'}
        </Button>
        {releaseBlockedReason && (
          <p className="text-xs text-muted-foreground">{releaseBlockedReason}</p>
        )}
      </div>
    );
  } else if (phase === 'release-unknown') {
    title = 'Release status unknown';
    body =
      'Could not read whether this class is released. Try again from the class list; Release is held back until it is known.';
  } else if (phase === 'released') {
    title = 'Print the results sheet and result labels';
    body = 'The results are released. Print the paperwork below and record it as printed.';
  } else if (phase === 'needs-initials') {
    title = `Record the judge's ${noun}`;
    body = `The judge's day is over. Print the marked catalog, have the judge ${noun === 'initials' ? 'initial' : 'sign'} it, then record it in Judge sign-off below.`;
  } else if (phase === 'done') {
    title = 'All done for this class';
    body =
      row.judgeSignedOffAt === null
        ? `Results are released and the paperwork is printed. The judge's ${noun} are collected at the end of their day.`
        : 'Results are released, the paperwork is printed and the judge has signed off.';
  } else if (phase === 'cancelled') {
    title = 'This class was cancelled';
    body = 'There are no results to check, release or print.';
  } else {
    title = 'No dogs ran in this class';
    body = 'Every entry was pulled, withdrawn or absent, so there are no results to release.';
  }
  return (
    <Card>
      <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Primary work
          </p>
          <h3 className="text-base font-semibold">{title}</h3>
          <p className="text-sm text-muted-foreground">{body}</p>
        </div>
        {action}
      </CardContent>
    </Card>
  );
}
