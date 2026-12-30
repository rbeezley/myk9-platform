/**
 * What one class row says about its entry: a result, a status word, the running order or a
 * refund. One rendering for the My Shows row and the show page row (MYK9-3365), so the two
 * never word an entry differently.
 *
 * @module MyEntriesPage/modules/ClassRowStatus
 */

import React from 'react';
import { Button } from '@/components/ui/button';
import { ResultBadge } from '@/components/common/ResultBadge';
import { getStatusDescriptor } from '@/components/status/statusIconGrammar';
import {
  buildResultCardModel,
  buildResultCardVisibility,
  formatOwnResultLine,
  type ResultCardModel,
} from '@/features/result-card';
import { runQueueStateNote } from '@myk9/ringside/run-queue';
import { refundNoteText } from './refundNoteText';
import { WAITLIST_NOTHING_DUE } from './myShowsCopy';
import { CLASS_ROW_TEXT } from './classRowStatusText';
import { isAwaitingReviewClass, isWaitlistPlace } from './showReviewCounts';
import type { RefundNote } from './showMoneyState';
import type { ClassRowKind } from './myShowDogState';
import type { ClassRowActions } from './classRowActions';
import type { MyShowClass } from './groupEntriesByShow';
import type { MyEntry } from './my-entries-types';

/**
 * Kinds of a class the dog has yet to run: the running order means something for these only. A
 * posted order (`runOrder` set) is the secretary's published number, shown as a plain fact. It
 * is not a place in line: that needs the day's progress and stays in Ringside (MYK9-2138).
 */
const RUN_ORDER_KINDS: ReadonlySet<ClassRowKind> = new Set<ClassRowKind>([
  'not-yet-eligible',
  'opens-later',
  'check-in-available',
  'closed-today',
  'checked-in',
  'at-gate',
  'come-to-gate',
]);

function runOrderText(kind: ClassRowKind, runOrder: number | undefined): string | null {
  return RUN_ORDER_KINDS.has(kind) && runOrder != null && runOrder > 0
    ? `Running order ${runOrder}`
    : null;
}

/**
 * The shared state words are lower case because they are also used mid-line. Standing alone on
 * a row beside "Pending review", they start with a capital (MYK9-3720).
 */
const ROW_WORD_CASE = 'inline-block first-letter:uppercase';

/** Rows with a muted word and no control. */
const PASSIVE_TEXT: Partial<Record<ClassRowKind, string>> = {
  'opens-later': CLASS_ROW_TEXT.opensLater,
  'closed-today': CLASS_ROW_TEXT.closedToday,
  'day-unknown': CLASS_ROW_TEXT.dayUnknown,
  'not-run': CLASS_ROW_TEXT.notRun,
};

export interface ClassRowStatusProps {
  cls: MyShowClass;
  actions: ClassRowActions;
  /** The order seen as the dog that owns this row, or undefined. */
  dogOrder: MyEntry | undefined;
  onPaper?: boolean | undefined;
  refundNote?: RefundNote | undefined;
  waitlistNothingDue?: boolean | undefined;
  /** Says the entry still waits on the secretary, where no dog-level line can say which one. */
  pendingReview?: boolean | undefined;
  /** Says the row holds a wait-list place, on a surface with no wait-list card to say it. */
  waitlisted?: boolean | undefined;
  seenResultReleaseKeys: Set<string>;
  onResultRevealClick?: ((model: ResultCardModel) => void) | undefined;
  /** The row's own "Check in" control, where the surface puts it beside the status. */
  checkInControl?: React.ReactNode;
}

export const ClassRowStatus: React.FC<ClassRowStatusProps> = ({
  cls,
  actions,
  dogOrder,
  onPaper = false,
  refundNote,
  waitlistNothingDue = false,
  pendingReview = false,
  waitlisted = false,
  seenResultReleaseKeys,
  onResultRevealClick,
  checkInControl,
}) => {
  const state = actions.display;
  const word = state.word;
  const passiveText = PASSIVE_TEXT[state.kind];
  const runOrder = runOrderText(state.kind, cls.runOrder);
  // An entry still pending review, or only wait-listed, is not yet one to check in.
  const awaitingPlace = isAwaitingReviewClass(cls) || isWaitlistPlace(cls);
  const paperNote = onPaper ? runQueueStateNote({ kind: 'paper' }) : null;

  return (
    <span className="myk9-entries-class-status">
      {state.kind === 'result' && renderResult()}
      {word && (
        <span
          className={`${ROW_WORD_CASE} font-semibold ${getStatusDescriptor('entry', word.status).colorClass}`}
        >
          {word.text}
        </span>
      )}
      {pendingReview && !word && state.kind !== 'result' && (
        <span className="font-semibold text-foreground">Pending review</span>
      )}
      {waitlisted && !word && state.kind !== 'result' && (
        <span className="font-semibold text-foreground">Waitlisted</span>
      )}
      {state.kind === 'offer-expired' && (
        <span className="block text-sm text-muted-foreground">{CLASS_ROW_TEXT.offerExpired}</span>
      )}
      {waitlistNothingDue && (
        <span className="block text-sm text-muted-foreground">{WAITLIST_NOTHING_DUE}</span>
      )}
      {refundNote && (
        <span className="block text-sm text-muted-foreground" data-testid="class-row-refund">
          {refundNoteText(refundNote)}
        </span>
      )}
      {checkInControl}
      {/* One muted word, no control. 'not-yet-eligible' has none on purpose: ahead of the trial
        day and not eligible either way (pending review, self check-in off, unresolved class),
        the dog-level status and the row's date already say what is true. 'closed-today' is the
        trial day with the secretary owning check-in. */}
      {passiveText && !(state.kind === 'closed-today' && awaitingPlace) && (
        <span className={`${ROW_WORD_CASE} text-muted-foreground`}>{passiveText}</span>
      )}
      {/* Settled without a score — absent, excused, withdrawn. The existing
        ResultBadge already names each one; only a row whose outcome was
        never recorded falls back to the bare word. */}
      {state.kind === 'absent' &&
        (state.outcomeStatus ? (
          <ResultBadge resultStatus={state.outcomeStatus} />
        ) : (
          <span className={`${ROW_WORD_CASE} text-muted-foreground`}>{CLASS_ROW_TEXT.absent}</span>
        ))}
      {/* Grouped with check-in: the posted running order is a fact about this class, shown
        beside the check-in state rather than buried under the class name. */}
      {runOrder && (
        <span
          className="whitespace-nowrap text-muted-foreground"
          data-testid="class-row-running-order"
        >
          {runOrder}
        </span>
      )}
      {runOrder && paperNote && (
        <span className="basis-full text-muted-foreground" data-testid="class-row-paper-note">
          {paperNote}
        </span>
      )}
    </span>
  );

  /**
   * A scored row. An unseen release replaces the static result with the same
   * "New result" reveal button the old details panel offered — the reveal is
   * the moment this page exists for, and a result the exhibitor has not opened
   * yet must not be spoiled by the row beside it.
   */
  function renderResult() {
    const resultModel = dogOrder
      ? buildResultCardModel({
          entry: { ...dogOrder, classes: [cls] },
          classEntry: cls,
          visibility: buildResultCardVisibility(cls),
        })
      : null;
    const unseen = resultModel != null && !seenResultReleaseKeys.has(resultModel.releaseKey);

    if (resultModel && unseen && onResultRevealClick) {
      return (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => onResultRevealClick(resultModel)}
          className="min-h-[44px] shrink-0 border-primary text-primary"
        >
          New result
        </Button>
      );
    }

    // One sentence, shared with Ringside: "Qualified, 0:52.40, 2nd of 14". A placement is
    // claimed only after release; before it the line carries "preliminary" and none.
    const resultLine = formatOwnResultLine({
      resultStatus: cls.resultStatus,
      searchTimeSeconds: cls.searchTimeSeconds,
      finalPlacement: cls.finalPlacement,
      resultsReleasedAt: cls.resultsReleasedAt,
      judgeSignedOffAt: cls.judgeSignedOffAt,
      ranCount: cls.classScoredCount,
    });

    // Scored, and nothing about it may be shown yet: say that rather than leave the row blank.
    if (!resultLine && !resultModel) {
      return <span className="text-muted-foreground">{CLASS_ROW_TEXT.awaitingResults}</span>;
    }

    return (
      <>
        {resultLine?.isPreliminary && !cls.judgeSignedOffAt && (
          <span className="font-semibold text-foreground">Waiting for judge approval</span>
        )}
        {resultLine && (
          <span className="font-medium tabular-nums" data-testid="own-result-line">
            {resultLine.text}
          </span>
        )}
        {resultLine?.isPreliminary && <span className="text-muted-foreground">preliminary</span>}
        {cls.totalFaults != null && cls.totalFaults > 0 && (
          <span className="font-medium text-warning">
            {cls.totalFaults} {cls.totalFaults === 1 ? 'fault' : 'faults'}
          </span>
        )}
        {resultModel && onResultRevealClick && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onResultRevealClick(resultModel)}
            className="min-h-[44px] shrink-0 border-border text-muted-foreground"
          >
            Result card
          </Button>
        )}
      </>
    );
  }
};
