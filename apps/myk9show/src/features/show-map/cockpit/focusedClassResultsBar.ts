import { OFFLINE_COIN_FLIP_MESSAGE } from '@/features/results-tab/CoinFlipDialog';
import type { ResultsClassRow } from '@/features/results-tab/buildResultsClassRows';
import { OFFLINE_RELEASE_REASON } from '@/features/results-tab/releaseClassRow';

export const POST_QUESTION = "Do the scores match the judge's sheets?";
const NO_DOGS_NOTE = 'No dogs ran in this class, so there are no results to post.';
const NO_PRINT_NOTE =
  'The results sheet is not ready to print yet. Print it from the print records later.';

const POSTED_NOTE = 'Posted. Exhibitors can see these results.';
/** A posted class whose judge's day is over: initials are recorded per judge per day (decision 2). */
const INITIALS_NOTE = "The judge's initials are recorded on Results.";

function postedBar(note: string, gates: FocusedClassResultsGates): FocusedClassResultsBar {
  return gates.canPrintResults
    ? { question: null, action: 'print', label: 'Print results', disabled: false, note }
    : noButton(note);
}

/** The post button says print only when the results sheet can open after it. */
function postLabel(gates: FocusedClassResultsGates): string {
  return gates.canPrintResults ? 'Post and print results' : 'Post results';
}

/** What the one button at the foot of a finished class does (MYK9-2693, decisions 6 and 9). */
export type FocusedClassResultsBarAction =
  /** Saves the check if needed, posts, then opens the results sheet to print. */
  | 'post-and-print'
  /** Posted, but the scores changed since the check: save the check again. Prints nothing. */
  | 'confirm'
  | 'coin-flip'
  /** Posted: opens the results sheet in the print panel. Posts nothing. */
  | 'print';

export interface FocusedClassResultsBar {
  /** The question above the button, asked only when the button posts. */
  question: string | null;
  action: FocusedClassResultsBarAction | null;
  label: string;
  disabled: boolean;
  /** One plain line under the button: why it is held back, or where things stand. */
  note: string | null;
}

export interface FocusedClassResultsGates {
  online: boolean;
  releasing: boolean;
  verifying: boolean;
  hiding: boolean;
  releaseBlockedReason: string | null;
  verifyBlockedReason: string | null;
  classRowSending: boolean;
  /** The results sheet can be opened in the print panel (it has a print link). */
  canPrintResults: boolean;
}

function noButton(note: string): FocusedClassResultsBar {
  return { question: null, action: null, label: '', disabled: true, note };
}

/** A class whose scores are not checked yet, or changed since the check. */
function needsCheckingBar(
  row: ResultsClassRow,
  gates: FocusedClassResultsGates,
  busy: boolean
): FocusedClassResultsBar {
  const released = Boolean(row.releasedAt);
  if (released && row.statusCompleted && gates.online && gates.classRowSending) {
    // The class row is still sending its own change (MYK9-2694): not the changed-scores warning.
    return noButton('The results are posted. This updates when the save finishes.');
  }
  if (!row.statusCompleted) {
    return noButton('Mark the class complete before its scores can be checked and posted.');
  }
  const blocked = !gates.online
    ? OFFLINE_RELEASE_REASON
    : row.resultsCanonical === null
      ? 'Restart the app before these scores can be posted'
      : (gates.verifyBlockedReason ?? gates.releaseBlockedReason);
  return released
    ? {
        question: null,
        action: 'confirm',
        label: gates.verifying ? 'Saving…' : 'Confirm scores',
        disabled: busy || blocked !== null,
        note:
          blocked ??
          'These results are posted, and the scores changed since they were checked. Look them over, then confirm.',
      }
    : {
        question: POST_QUESTION,
        action: 'post-and-print',
        label: gates.verifying ? 'Saving…' : gates.releasing ? 'Posting…' : postLabel(gates),
        disabled: busy || blocked !== null,
        note: blocked ?? (gates.canPrintResults ? null : NO_PRINT_NOTE),
      };
}

/**
 * The button's job for each results phase. The rules are the Results tab's `PrimaryWork` ones,
 * so Show Desk and Results never disagree about whether a class can be posted.
 */
export function focusedClassResultsBar(
  row: ResultsClassRow,
  gates: FocusedClassResultsGates
): FocusedClassResultsBar {
  const busy = gates.releasing || gates.verifying || gates.hiding;
  switch (row.phase) {
    case 'needs-coin-flip':
      return {
        question: null,
        action: 'coin-flip',
        label: 'Record coin flip',
        disabled: busy || !gates.online,
        note: gates.online
          ? 'Some dogs finished with the same score and time. Flip a coin, then record who won.'
          : OFFLINE_COIN_FLIP_MESSAGE,
      };
    case 'needs-checking':
      return needsCheckingBar(row, gates, busy);
    case 'ready-to-release':
      return {
        question: POST_QUESTION,
        action: 'post-and-print',
        label: gates.releasing ? 'Posting…' : postLabel(gates),
        disabled: busy || gates.releaseBlockedReason !== null,
        note: gates.releaseBlockedReason ?? (gates.canPrintResults ? null : NO_PRINT_NOTE),
      };
    case 'released':
    case 'needs-initials':
    case 'done':
      // A class where every dog was absent still owes the judge's sign-off (needs-initials, then
      // done) but never had anything to post or print.
      if (!row.releasedAt) {
        return noButton(
          row.phase === 'needs-initials' ? `${NO_DOGS_NOTE} ${INITIALS_NOTE}` : NO_DOGS_NOTE
        );
      }
      return postedBar(
        row.phase === 'needs-initials' ? `${POSTED_NOTE} ${INITIALS_NOTE}` : POSTED_NOTE,
        gates
      );
    case 'release-unknown':
      return noButton(
        'Could not read whether this class is posted. Post is held back until it is known.'
      );
    case 'not-started':
    case 'in-ring':
      return noButton(
        `${row.scoredCount} of ${row.expectedCount} scored. Post opens once every dog is scored.`
      );
    case 'cancelled':
      return noButton('This class was cancelled, so there are no results to post.');
    case 'no-dogs':
      return noButton(NO_DOGS_NOTE);
  }
}
