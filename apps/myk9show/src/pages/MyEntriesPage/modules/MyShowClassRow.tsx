/**
 * One class row inside a dog card: class name · when · state.
 *
 * The state column is the whole point of the row — it is either what already
 * happened (a result) or the one control the exhibitor can use right now
 * (check in / change). It never carries both, and it never hides behind a
 * disclosure: at the gate, on a phone, an affordance you have to expand is an
 * affordance you do not have.
 *
 * Split out of `MyShowDogCard.tsx` so both files stay well under the 500-line
 * limit; every predicate is derived by `deriveClassRowState` (D4) and the row
 * only chooses copy and colour from the `kind` it is handed.
 *
 * @module MyEntriesPage/modules/MyShowClassRow
 */

import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ResultBadge } from '@/components/common/ResultBadge';
import { refundNoteText } from './refundNoteText';
import { WAITLIST_NOTHING_DUE } from './myShowsCopy';
import type { RefundNote } from './showMoneyState';
import { getStatusDescriptor } from '@/components/status/statusIconGrammar';
import {
  buildResultCardModel,
  buildResultCardVisibility,
  formatOwnResultLine,
  type ResultCardModel,
} from '@/features/result-card';
import { formatWeekdayMonthDay } from '@/lib/format/dates';
import { formatTrialLabel } from '@myk9/core';
import { ClassRequirementsDialog } from '@/features/at-show/slots/RequirementsDialog';
import { formatStartTime } from '@/components/schedule/schedule-timeline.utils';
import { runQueueStateNote } from '@myk9/ringside/run-queue';
import { canLeaveClass } from './leaveClassRow';
import { canChangeClass, classChangesClosedByShow } from './changeClassRow';
import { LINK_CLASS, MyShowClassRowTools } from './MyShowClassRowTools';
import type { ClassRowKind } from './myShowDogState';
import { CLASS_ROW_TEXT, classRowDisplay } from './classRowStatusText';
import type { DayCheckInContext } from './dayCheckIn';
import type { MyShowClass } from './groupEntriesByShow';
import type { MyEntry } from './my-entries-types';
import { findOwningDog, toDogEntryView } from './myEntryDogView';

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

/** Rows with a muted word and no control. */
const PASSIVE_TEXT: Partial<Record<ClassRowKind, string>> = {
  'opens-later': CLASS_ROW_TEXT.opensLater,
  'closed-today': CLASS_ROW_TEXT.closedToday,
  'day-unknown': CLASS_ROW_TEXT.dayUnknown,
  'not-run': CLASS_ROW_TEXT.notRun,
};

export interface MyShowClassRowProps {
  cls: MyShowClass;
  /** The class's judge, when known; nothing renders otherwise. */
  judgeName?: string | undefined;
  dogName: string;
  /** MYK9-1970: the class is scored on paper, so its running order carries the paper note. */
  onPaper?: boolean | undefined;
  /** The order that owns this class row — the dialogs and result card key off it. */
  order: MyEntry | undefined;
  /** MYK9-2674: the refund issued for THIS withdrawn or pulled entry, if any. */
  refundNote?: RefundNote | undefined;
  /** MYK9-3287: an unpaid class the secretary waitlisted, with confirmed rows. */
  waitlistNothingDue?: boolean | undefined;
  /** Everything the day gate needs; shared across the whole card. */
  checkInContext: DayCheckInContext;
  /** Drop the trial number when the show only ever had one trial. */
  showTrialNumber: boolean;
  /**
   * The show this row belongs to. Empty during the partial-replication window,
   * which is a guard the leave control needs — see `canLeaveClass`.
   */
  showId: string;
  seenResultReleaseKeys: Set<string>;
  onCheckInClass: (cls: MyShowClass) => void;
  onOpenCheckIn: (order: MyEntry, cls: MyShowClass) => void;
  editableOrderIds?: ReadonlySet<string> | undefined;
  onEditEntry?: ((order: MyEntry) => void) | undefined;
  /**
   * MYK9-631 AC3: open the Withdraw-or-Pull chooser for THIS class. A row verb
   * rather than a menu item, because leaving a class is per class — and the
   * order picker that used to stand in front of it is what AC3 deletes.
   */
  onLeaveClass: (cls: MyShowClass, classWhen: string) => void;
  /** Every class this dog is entered in at this show: the class change sheet skips them. */
  dogClassIds?: ReadonlySet<string> | undefined;
  /** Re-read the entries after a class change request is sent or taken back. */
  onClassChanged?: (() => void | Promise<void>) | undefined;
  onResultRevealClick?: ((model: ResultCardModel) => void) | undefined;
}

const NO_CLASS_IDS: ReadonlySet<string> = new Set();

/**
 * The order seen as the dog that owns this class row: the check-in dialog, its Pull toast and
 * the result card name that dog and its armband. The order's own `dogName` / `armband` mirror
 * its FIRST dog, so a second dog's card read the first dog's number (MYK9-2776).
 */
function asDogOrder(order: MyEntry | undefined, classRowId: string): MyEntry | undefined {
  const dog = order ? findOwningDog(order, classRowId) : undefined;
  return order && dog ? toDogEntryView(order, dog) : order;
}

/**
 * The editor opens on THIS dog's slice of the order and, when the row maps to one of its classes,
 * only that class, so a second dog or a same-named class is never edited by mistake (MYK9-3180).
 */
function classScopedView(dogOrder: MyEntry, classRowId: string): MyEntry {
  const own = dogOrder.classes.filter(c => c.id === classRowId);
  // The entry id follows the class row too: presence and history key on it.
  return own[0] ? { ...dogOrder, id: own[0].id, classes: own } : dogOrder;
}

export const MyShowClassRow: React.FC<MyShowClassRowProps> = ({
  cls,
  judgeName,
  dogName,
  onPaper = false,
  order,
  refundNote,
  waitlistNothingDue = false,
  checkInContext,
  showTrialNumber,
  showId,
  seenResultReleaseKeys,
  onCheckInClass,
  onOpenCheckIn,
  editableOrderIds,
  onEditEntry,
  onLeaveClass,
  dogClassIds = NO_CLASS_IDS,
  onClassChanged,
  onResultRevealClick,
}) => {
  const [requirementsOpen, setRequirementsOpen] = useState(false);
  const state = classRowDisplay(cls, checkInContext);
  const dogOrder = asDogOrder(order, cls.id);
  const word = state.word;
  const passiveText = PASSIVE_TEXT[state.kind];

  const startTime = formatStartTime(cls.startTime ?? null);
  // Day and time lead the row so two classes with the same name on different days or times are
  // told apart without reading further (MYK9-2988). A missing time is simply absent, never "TBD".
  const when = [cls.trialDate ? formatWeekdayMonthDay(cls.trialDate) : null, startTime].filter(
    (part): part is string => Boolean(part)
  );
  const timeNotPosted = Boolean(cls.trialDate) && !startTime;
  const trialLabel =
    showTrialNumber && (cls.trialName || cls.trialNumber)
      ? formatTrialLabel({ name: cls.trialName, trialNumber: cls.trialNumber })
      : null;
  const runOrder = runOrderText(state.kind, cls.runOrder);
  const paperNote = onPaper ? runQueueStateNote({ kind: 'paper' }) : null;

  // All five terms live in `leaveClassRow.ts` so the rule is drivable without a
  // render. Deliberately NOT gated on the entry-close deadline — see that
  // module and `docs/plan-exhibitor-show-actions.md` §4 Q9.
  const canLeave = canLeaveClass({
    kind: state.kind,
    isPastShow: checkInContext.isPastShow,
    isShowClosedOut: Boolean(order?.isShowClosedOut),
    unresolved: Boolean(cls.unresolved),
    hasShowId: showId !== '',
    isOpenWaitlistOffer: Boolean(cls.isOpenWaitlistOffer),
  });
  const canChange = canChangeClass({
    kind: state.kind,
    isPastShow: checkInContext.isPastShow,
    isShowClosedOut: Boolean(order?.isShowClosedOut),
    unresolved: Boolean(cls.unresolved),
    hasShowId: showId !== '',
    entryStatus: cls.entryStatus,
    closedByShowSwitch: classChangesClosedByShow(order, checkInContext.now),
  });
  // The same discriminator the row already shows. Two trials of one show can
  // run a class with the SAME display name, which is why RemoveFromClassDialog
  // keys its body on the class id — but the destructive control and all three
  // of the chooser's steps were naming the class by that ambiguous string
  // alone, so a screen-reader user got two identical buttons.
  const classWhen = [when[0] ?? null, trialLabel].filter(Boolean).join(' · ');

  return (
    <div className="myk9-entries-class-row">
      <span className="myk9-entries-class-when">
        <span className="font-semibold text-foreground">{when.join(' · ')}</span>
        {timeNotPosted && <span className="block">Time not posted</span>}
        {trialLabel && <span className="block">{trialLabel}</span>}
      </span>
      <span className="myk9-entries-class-main">
        <span className="myk9-entries-class-name text-foreground">{cls.name}</span>
        {judgeName && <span className="myk9-entries-class-when-detail">Judge {judgeName}</span>}
      </span>
      <span className="myk9-entries-class-state">
        <span className="myk9-entries-class-status">
          {state.kind === 'result' && renderResult()}
          {word && (
            <span
              className={`font-semibold ${getStatusDescriptor('entry', word.status).colorClass}`}
            >
              {word.text}
            </span>
          )}
          {waitlistNothingDue && (
            <span className="block text-sm text-muted-foreground">{WAITLIST_NOTHING_DUE}</span>
          )}
          {refundNote && (
            <span className="block text-sm text-muted-foreground" data-testid="class-row-refund">
              {refundNoteText(refundNote)}
            </span>
          )}
          {state.kind === 'check-in-available' && (
            <button
              type="button"
              onClick={() => onCheckInClass(cls)}
              aria-label={`Check in ${dogName} for ${cls.name}`}
              className={LINK_CLASS}
            >
              {CLASS_ROW_TEXT.checkIn}
            </button>
          )}
          {/* One muted word, no control. 'not-yet-eligible' has none on purpose: ahead of the trial
            day and not eligible either way (pending review, self check-in off, unresolved class),
            the dog-level status and the row's date already say what is true. 'closed-today' is the
            trial day with the secretary owning check-in. */}
          {passiveText && <span className="text-muted-foreground">{passiveText}</span>}
          {/* Settled without a score — absent, excused, withdrawn. The existing
            ResultBadge already names each one; only a row whose outcome was
            never recorded falls back to the bare word. */}
          {state.kind === 'absent' &&
            (state.outcomeStatus ? (
              <ResultBadge resultStatus={state.outcomeStatus} />
            ) : (
              <span className="text-muted-foreground">{CLASS_ROW_TEXT.absent}</span>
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
        {/* Secondary, but labelled in words: change, requirements and the one destructive verb. */}
        <MyShowClassRowTools
          cls={cls}
          kind={state.kind}
          dogName={dogName}
          showId={showId}
          order={order}
          dogOrder={dogOrder}
          dogClassIds={dogClassIds}
          classWhen={classWhen}
          canLeave={canLeave}
          canChange={canChange}
          onOpenCheckIn={onOpenCheckIn}
          onChangeHandler={
            order && dogOrder && onEditEntry && editableOrderIds?.has(order.id)
              ? () => onEditEntry(classScopedView(dogOrder, cls.id))
              : undefined
          }
          onOpenRequirements={() => setRequirementsOpen(true)}
          onLeaveClass={onLeaveClass}
          onClassChanged={onClassChanged}
        />
      </span>
      {requirementsOpen && cls.classId && (
        <ClassRequirementsDialog
          isOpen
          onClose={() => setRequirementsOpen(false)}
          showEntryCount={false}
          perAreaFromClass
          {...(cls.trialTimezone ? { timeZone: cls.trialTimezone } : {})}
          classData={{
            id: cls.classId,
            element: '',
            level: '',
            class_name: cls.name,
            entry_count: 0,
          }}
        />
      )}
    </div>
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
