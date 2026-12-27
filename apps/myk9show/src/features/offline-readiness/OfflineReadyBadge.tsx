import { StatusChange } from '@/components/common/StatusChange';
import { useEffect } from 'react';
import { CloudDownload, RefreshCw, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useOnlineStatus } from '@/lib/networkUtils';
import { useHeldConflictCount } from '@/features/replication-conflicts/heldConflictStore';
import { SaveUnsentCopyButton } from '@/features/unsent-copy/SaveUnsentCopyButton';
import { ChoiceNeededButton } from './ChoiceNeededButton';
import { OfflineStatusLine } from './OfflineStatusLine';
import { cn } from '@/lib/utils';
import {
  hasTriedAutoSave,
  markAutoSaveTried,
  markSavePressed,
  wasLatestSaveByItself,
} from './autoSaveAttempts';
import { SavedOnDeviceButton } from './SavedOnDeviceButton';
import { onlyFormsMissing } from './computeOfflineReadiness';
import { useOfflineReadiness } from './useOfflineReadiness';

interface OfflineReadyBadgeProps {
  showId: string | undefined;
  /** The device's change status, folded onto the same line (e.g. "All changes saved"). */
  note?: string | undefined;
  /** Whether the note needs the secretary's attention (conflict, error) rather than reassures. */
  noteNeedsAttention?: boolean | undefined;
  /** MYK9-2011: the note is a count of unsent scores, and tapping it opens their list. */
  noteHref?: string | undefined;
  /**
   * MYK9-1621: false = before the show's prompt window (`isInOfflinePromptWindow`). An unsaved
   * device then shows no amber sentence, only a quiet "Save for show day" button. Defaults to
   * true so ringside surfaces keep the prompt.
   */
  inPromptWindow?: boolean | undefined;
  /**
   * MYK9-1994: save the offline copy without being asked. Set only when the show's dates are
   * known and today is inside the automatic-save window (MYK9-3668: longer than the prompt's). The value names who is signed in and which
   * show, and one attempt is made per value for the whole page session, so a remount (a tab or
   * route change) never starts another full sync; a new sign-in is a new value.
   */
  autoSaveKey?: string | undefined;
  /**
   * MYK9-3428: the show header's quiet form. A saved, online device with `allSaved` shows only
   * "Saved" (details on tap), and going offline draws an amber chip. Ringside keeps the full line.
   */
  quietWhenSaved?: boolean | undefined;
  /** Nothing is waiting, refused or still being checked (the note reads "All changes saved"). */
  allSaved?: boolean | undefined;
}

/**
 * Ambient per-show offline readiness (MYK9-203), styled after
 * ShowDeskSyncStatus. Green: this device can run the show without internet.
 * Not ready: the badge itself is the fix — clicking it primes the show.
 *
 * MYK9-1282: one plain sentence ("Offline copy: not saved on this device") plus one action
 * ("Save for show day"), instead of a button whose label needed a tooltip. The device's change
 * status ("All changes saved") is folded into the same line through `note`, so the header
 * carries one device line, visually separate from the show's status.
 *
 * Every word of meaning used to live in `title`, which is hover-only. INTENT
 * bans hover-only interactions outright, and the surfaces this appears on are
 * tablets at ringside where there is no hover at all — so the one control that
 * recovers a device with no connection explained itself only to a mouse. The
 * visible label now names the ACTION.
 *
 * `title` deliberately stays a DESCRIPTION rather than becoming an aria-label:
 * aria-label replaces the accessible name outright, and a name that does not
 * contain the visible words breaks WCAG 2.5.3 (Label in Name) for anyone
 * driving the app by voice.
 */
export function OfflineReadyBadge(props: OfflineReadyBadgeProps) {
  // Read once: the store rereads every replicated table per subscriber.
  const heldCount = useHeldConflictCount(props.showId);
  // The choice button is its own element, outside the status line's live region (MYK9-1995).
  return (
    <>
      <ChoiceNeededButton showId={props.showId} count={heldCount} />
      <OfflineReadyStatus {...props} heldCount={heldCount} />
      <SaveUnsentCopyButton />
    </>
  );
}

function OfflineReadyStatus({
  showId,
  note,
  noteNeedsAttention,
  noteHref,
  inPromptWindow = true,
  autoSaveKey,
  quietWhenSaved = false,
  allSaved = false,
  heldCount,
}: OfflineReadyBadgeProps & { heldCount: number }) {
  const { readiness, priming, primeFailed, prime } = useOfflineReadiness(showId);
  const isOnline = useOnlineStatus();
  const needsCopy = readiness !== null && !readiness.ready;
  useEffect(() => {
    if (!autoSaveKey || !needsCopy || !isOnline || priming || hasTriedAutoSave(autoSaveKey)) return;
    markAutoSaveTried(autoSaveKey);
    void prime();
  }, [autoSaveKey, needsCopy, isOnline, priming, prime]);
  const save = () => {
    if (autoSaveKey) markSavePressed(autoSaveKey);
    void prime();
  };
  // MYK9-3668: before the prompt window, a save nobody asked for fails quietly.
  const savedByItself = Boolean(autoSaveKey && wasLatestSaveByItself(autoSaveKey));

  const noteTone = noteNeedsAttention ? 'text-warning' : 'text-muted-foreground';
  const message = note && <StatusChange value={note}>{note}</StatusChange>;
  // Quiet header: "All changes saved" is the routine, so it is not repeated beside a problem.
  const quietNote = quietWhenSaved && allSaved;
  const noteText =
    !note || quietNote ? null : noteHref ? (
      <Link to={noteHref} className={`inline-flex min-h-11 items-center underline ${noteTone}`}>
        {message}
      </Link>
    ) : (
      <span className={noteTone}>{message}</span>
    );

  if (!readiness) {
    return noteText ? (
      <span role="status" className="inline-flex min-h-11 items-center text-sm">
        {noteText}
      </span>
    ) : null;
  }

  // MYK9-1744: offline, a saved device turns amber and says so in the same one line. The note
  // (`useSyncNote`) already carries the offline wording and the pending-change count.
  if (readiness.ready && !isOnline) {
    return (
      <OfflineStatusLine
        note={note ?? 'Offline · scores saved on this device'}
        href={noteHref}
        className={cn(
          'min-h-11 flex-wrap gap-x-2 gap-y-1 text-sm',
          quietWhenSaved && 'rounded-md border border-warning/30 bg-warning/10 px-3 font-medium'
        )}
      />
    );
  }

  if (readiness.ready) {
    const asOfDetail = readiness.asOf
      ? new Date(readiness.asOf).toLocaleString(undefined, {
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
        })
      : null;
    const readyDetail = asOfDetail
      ? `This show and your permissions are saved on this device. The oldest part was saved ${asOfDetail}.`
      : 'This show and your permissions are saved on this device.';
    if (quietWhenSaved) {
      // Words for anything still moving; a choice to make has its own button, so no "Saved" then.
      if (!allSaved) {
        return noteText ? (
          <span role="status" className="inline-flex min-h-11 items-center text-sm">
            {noteText}
          </span>
        ) : null;
      }
      return heldCount > 0 ? null : <SavedOnDeviceButton detail={readyDetail} />;
    }
    return (
      <span
        role="status"
        // "The oldest part" rather than "as of": some scopes (the show row, judge
        // assignments) have no per-scope watermark, so this is the oldest
        // KNOWN sync, not a guarantee about every cached row.
        title={readyDetail}
        className="inline-flex min-h-11 flex-wrap items-center gap-x-2 gap-y-1 text-sm text-success max-sm:gap-x-1.5 max-sm:text-[13px]"
      >
        <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden />
        {/* A phone's one device row has no room for the long form (MYK9-2969). */}
        <span className="max-sm:hidden">Offline copy: saved on this device</span>
        <span className="sm:hidden">Saved on this device</span>
        {noteText && <span aria-hidden="true">·</span>}
        {noteText}
      </span>
    );
  }

  // Said plainly, also after a failed download: the show itself is saved (MYK9-3534).
  const formsOnly = onlyFormsMissing(readiness);
  const actionDetail = formsOnly
    ? 'The show is saved. The official forms still need one online download.'
    : primeFailed
      ? "Couldn't save the show to this device. You may be offline. Try again once you have a connection."
      : 'This device would not survive losing internet for this show. Save the show to this device.';

  // Outside the window nothing is wrong yet, but the action stays reachable. A failed save the
  // user pressed for is their own action coming back, so it keeps its message.
  if (!inPromptWindow && (!primeFailed || savedByItself)) {
    return (
      <span className="inline-flex min-h-11 flex-wrap items-center gap-x-2 gap-y-1 text-sm max-sm:gap-x-1.5 max-sm:text-[13px]">
        {noteText && (
          <span role="status" className="inline-flex items-center">
            {noteText}
          </span>
        )}
        <button
          type="button"
          onClick={save}
          disabled={priming}
          title={actionDetail}
          data-offline-missing={readiness.missing.join(',')}
          className="inline-flex min-h-11 items-center gap-2 rounded-md border border-input bg-background px-3 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-70 max-sm:gap-1.5 max-sm:px-2 max-sm:text-[13px]"
        >
          {priming ? (
            <>
              <RefreshCw className="h-4 w-4 motion-safe:animate-spin" aria-hidden />
              Saving to this device…
            </>
          ) : (
            <>
              <CloudDownload className="h-4 w-4" aria-hidden />
              Save for show day
            </>
          )}
        </button>
      </span>
    );
  }

  return (
    <span className="inline-flex min-h-11 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      <span role="status" className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
        {/* Phones keep the amber button as the one visible signal for the routine reminder and read
            the sentence aloud only; a failed save keeps its message on screen (MYK9-2969). */}
        <span
          className={`inline-flex items-center gap-2 text-warning ${primeFailed || formsOnly ? '' : 'max-sm:sr-only'}`}
        >
          <CloudDownload className="h-4 w-4" aria-hidden />
          {formsOnly
            ? 'Official forms need one online download'
            : primeFailed
              ? "Couldn't save the offline copy"
              : 'Offline copy: not saved on this device'}
        </span>
        {noteText && (
          <span aria-hidden="true" className="max-sm:hidden">
            ·
          </span>
        )}
        {noteText}
      </span>
      <button
        type="button"
        onClick={save}
        disabled={priming}
        title={actionDetail}
        // Which signals are missing, for diagnosis (MYK9-766): the visible copy
        // deliberately names the action, not the scopes.
        data-offline-missing={readiness.missing.join(',')}
        className="inline-flex min-h-11 items-center gap-2 rounded-md border border-warning/30 bg-warning/10 px-2 sm:px-3 text-sm text-warning hover:bg-warning/20 disabled:opacity-70"
      >
        {priming ? (
          <>
            <RefreshCw className="h-4 w-4 motion-safe:animate-spin" aria-hidden />
            Saving to this device…
          </>
        ) : primeFailed ? (
          'Try again'
        ) : (
          'Save for show day'
        )}
      </button>
    </span>
  );
}
