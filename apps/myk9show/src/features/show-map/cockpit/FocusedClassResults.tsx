import { useId } from 'react';
import { useLocation } from 'react-router-dom';
import { Printer } from 'lucide-react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ClassResultsTable } from '@/features/results-tab/ClassResultsTable';
import { OFFLINE_COIN_FLIP_MESSAGE } from '@/features/results-tab/CoinFlipDialog';
import { CoinFlipPanel } from '@/features/results-tab/CoinFlipPanel';
import { coinFlipAction } from '@/features/results-tab/coinFlipRows';
import { HideResultsButton, hideBlockedReason } from '@/features/results-tab/HideResultsButton';
import { ResultsRefreshFailedAlert } from '@/features/results-tab/ResultsRefreshFailedAlert';
import { ResultsVerifiedLine } from '@/features/results-tab/ResultsVerifiedLine';
import { useAuth } from '@/hooks/useAuth';
import { useReserveBottomAbove } from '@/hooks/useReserveBottomAbove';
import { useShowManageScope } from '@/hooks/useShowManageScope';
import { focusedClassResultsBar } from './focusedClassResultsBar';
import { useFocusedClassResults } from './useFocusedClassResults';

const RESULTS_SHEET = 'results-sheet';

/**
 * A finished class's scores and its one next step, on Show Desk (MYK9-2693, decisions 1, 6 and 9).
 * The scores come straight after the class name, and the one button sits in a bar that stays at
 * the foot of the screen. Posting saves the check if it is still owed, posts, and only then opens
 * the results sheet in the class's print panel. Printing or previewing never posts.
 */
export function FocusedClassResults({
  showId,
  classId,
  className,
  timeZone,
  canPrintResults,
  onPrint,
}: {
  showId: string;
  classId: string;
  className: string;
  timeZone: string;
  /** The results sheet has a print link, so the panel can open it. */
  canPrintResults: boolean;
  /** Opens the class's print panel on these sheets. */
  onPrint: (reportIds: readonly string[]) => void;
}) {
  const results = useFocusedClassResults(showId, classId);
  const { user } = useAuth();
  // Same rule as the Results class detail: only a scope RESOLVED as non-operator loses Hide.
  const manageScope = useShowManageScope(showId);
  const canOperate = !(manageScope.status === 'resolved' && !manageScope.canOperate);
  const { row, control } = results;
  const noteId = useId();
  // Fix comes back to the desk as it is now (day, judge and status filters kept), this class open.
  const { pathname, search } = useLocation();
  const deskParams = new URLSearchParams(search);
  deskParams.set('focus', classId);
  deskParams.set('anchor', classId);
  const fixReturnTo = `${pathname}?${deskParams.toString()}`;
  // The bar sits at the foot of the screen: toasts ("Results posted") rise above it (MYK9-1217).
  const barRef = useReserveBottomAbove<HTMLDivElement>(Boolean(row));

  if (results.readState === 'loading') {
    return (
      <p className="text-sm text-muted-foreground" role="status">
        Reading the scores…
      </p>
    );
  }
  if (!row) {
    return (
      <Alert variant="destructive">
        <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
          <span>
            Couldn&apos;t load the scores, so this class can&apos;t be posted from here yet.
          </span>
          <Button type="button" variant="outline" className="min-h-11" onClick={results.retry}>
            Try again
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  const bar = focusedClassResultsBar(row, {
    online: control.isOnline,
    releasing: control.releasing,
    verifying: control.verifying,
    hiding: control.hiding,
    releaseBlockedReason: control.releaseBlockedReason,
    verifyBlockedReason: control.verifyBlockedReason,
    classRowSending: control.classRowSending,
    canPrintResults,
  });
  const press = async () => {
    if (bar.action === 'coin-flip') control.setCoinFlipOpen(true);
    else if (bar.action === 'print') onPrint([RESULTS_SHEET]);
    else if (bar.action === 'confirm') await results.post();
    else if (bar.action === 'post-and-print') {
      const outcome = await results.post();
      // Only a post that went through opens the sheet: a refused or failed one prints nothing.
      if (outcome.kind === 'released' && canPrintResults) onPrint([RESULTS_SHEET]);
    }
  };
  const busy = control.releasing || control.verifying || control.hiding;
  const released = Boolean(row.releasedAt);

  return (
    <section aria-label={`${className} scores`} className="space-y-3">
      {row.verifiedAt && row.phase !== 'needs-checking' && (
        <ResultsVerifiedLine
          row={row}
          timeZone={timeZone}
          currentUserId={user?.id ?? null}
          verifying={control.verifying}
          releasing={control.releasing}
          online={control.isOnline}
          onUndo={results.undoCheck}
        />
      )}
      {results.refreshFailed && <ResultsRefreshFailedAlert onRetry={results.retry} />}
      <ClassResultsTable showId={showId} row={row} returnTo={fixReturnTo} />
      {coinFlipAction(row) === 'change' && (
        <div className="space-y-1">
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={!control.isOnline || busy}
            onClick={() => control.setCoinFlipOpen(true)}
          >
            Change coin-flip order
          </Button>
          {!control.isOnline && (
            <p className="text-xs text-muted-foreground">{OFFLINE_COIN_FLIP_MESSAGE}</p>
          )}
        </div>
      )}
      <div
        ref={barRef}
        role="region"
        aria-label={`Post ${className} results`}
        className="sticky bottom-0 z-10 mx-[calc(-1*min(1.25rem,6.25vw))] flex [container-type:inline-size] flex-wrap items-center justify-between gap-3 border-t bg-card/95 px-[min(1.25rem,6.25vw)] py-3 backdrop-blur supports-[backdrop-filter]:bg-card/80"
        data-testid="focused-class-results-bar"
      >
        <div id={noteId} className="min-w-0 space-y-0.5 text-sm" aria-live="polite">
          {bar.question && <p className="font-medium">{bar.question}</p>}
          {bar.note && <p className="text-xs text-muted-foreground">{bar.note}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canOperate && released && (
            <HideResultsButton
              className={className}
              hiding={control.hiding}
              blockedReason={hideBlockedReason({
                online: control.isOnline,
                busy: control.releasing || control.verifying,
              })}
              onHide={results.hide}
            />
          )}
          {bar.action && (
            <Button
              type="button"
              variant={bar.action === 'print' ? 'outline' : 'default'}
              className="min-h-11 gap-2 max-lg:[@container(width<12rem)]:h-auto max-lg:[@container(width<12rem)]:w-full max-lg:[@container(width<12rem)]:flex-wrap max-lg:[@container(width<12rem)]:whitespace-normal max-lg:[@container(width<12rem)]:px-1"
              disabled={bar.disabled}
              aria-describedby={bar.question || bar.note ? noteId : undefined}
              onClick={() => void press()}
            >
              {(bar.action === 'print' || bar.action === 'post-and-print') && (
                <Printer className="h-4 w-4" aria-hidden="true" />
              )}
              {bar.label}
            </Button>
          )}
        </div>
      </div>
      <CoinFlipPanel
        showId={showId}
        row={row}
        isNationals={results.isNationals}
        rankingKeyState={results.rankingKeyState}
        onRetry={results.retry}
        online={control.isOnline}
        open={control.coinFlipOpen}
        onOpenChange={control.setCoinFlipOpen}
      />
    </section>
  );
}
