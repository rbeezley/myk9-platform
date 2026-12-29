import { useState } from 'react';
import { AlertTriangle, ChevronDown } from 'lucide-react';

import { cn } from '@/lib/utils';
import type { SecretaryCockpitRunOrderControls } from './secretaryCockpitTypes';
import type { ClassEntryBreakdown } from '@/features/entry-operations/classEntryBreakdown';
import { buildFocusedClassFacts } from './focusedClassFacts';

import { CockpitActionLink } from './CockpitActionLink';
import { ClassChecklistSection } from './ClassChecklistSection';
import { FocusedClassRequirements } from './FocusedClassRequirements';
import { FocusedClassActionsMenu, type FocusedClassEditAction } from './FocusedClassActionsMenu';
import { RunOrderUndoNotice } from './RunOrderUndoNotice';
import { focusedClassDelay } from './focusedClassDelay';
import { formatTrialIdentity } from './secretaryCockpitModel';
import type {
  FocusedClassModel,
  SecretaryCockpitAttention,
  SecretaryCockpitClass,
  SecretaryCockpitTrial,
} from './secretaryCockpitTypes';
import { FocusedClassHeader } from './FocusedClassHeader';
import { FocusedClassSummaryLine } from './FocusedClassCompactBits';
import {
  actualTimingText,
  expectedStartValue,
  focusedClassSummaryParts,
} from './focusedClassTiming';
import { entriesEmptyReason } from './cockpitClassEntries';
import { ClassEntriesTable, InRingTile } from './FocusedClassEntries';
import { HeldEntriesNotice } from './HeldEntriesNotice';
import { CheckInFoldButton } from './CheckInFoldButton';
import { InRingInline } from './InRingInline';
import { useElementWidth } from '@/hooks/useElementWidth';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { FULL_CHECKLIST_HEIGHT_QUERY, FULL_CHECKLIST_MIN_WIDTH } from './checklistLayout';
import {
  FOCUSED_CLASS_SCROLL_MARGIN_CLASS,
  FOCUSED_CLASS_SCROLL_MARGIN_CLASS_IN_PANEL,
  type FocusedClassPinMode,
} from '@/components/shows/ShowDetails/showStickyLayout';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import type { EntriesRefresh } from '@/components/entries/management/checkInDesk/entriesRefresh';

const NO_ENTRIES: ClassEntryBreakdown = { entered: 0, pending: 0 };

export function SecretaryCockpitFocusedClass({
  showId,
  focused,
  sourceClass,
  trial,
  attention,
  timeZone,
  pinMode = 'none',
  cardListed = false,
  canManageShow,
  onCommand,
  runOrder,
  editClass,
  entryBreakdownByClassId,
  onRefreshEntries,
  putBackEntries,
  showName,
}: {
  showId: string;
  focused: FocusedClassModel | null;
  sourceClass: SecretaryCockpitClass | null;
  trial: SecretaryCockpitTrial | null;
  attention: readonly SecretaryCockpitAttention[];
  timeZone: string;
  /** Rendered in the split's own-scroll panel (SecretaryCockpit), so the header pins to it. */
  pinMode?: FocusedClassPinMode;
  /**
   * The class's card is in the schedule (MYK9-2143). The card already says the count, the judge
   * and the times, so the header keeps to the name, the status and its controls. False (a class
   * the secretary's own work moved out of the filter) keeps the full line, the only place left
   * that says them.
   */
  cardListed?: boolean;
  canManageShow: boolean;
  onCommand: (commandId: string) => void;
  /** Run-order auto-sort for the focused class (F29b phase 2a). */
  runOrder?: SecretaryCockpitRunOrderControls | undefined;
  /**
   * Edit class, the header's button and an Actions menu item; the cockpit owns its dialogs
   * (MYK9-956). The panel it opens holds every class setting (MYK9-2379).
   */
  editClass?: FocusedClassEditAction | undefined;
  /** Entered/pending per class, the schedule row's own count (MYK9-943); absent until entries are read. */
  entryBreakdownByClassId?: ReadonlyMap<string, ClassEntryBreakdown> | undefined;
  /** Re-reads the page's entries after a Check-in cell write (MYK9-1797). */
  onRefreshEntries?: EntriesRefresh | undefined;
  /** The stored entries by id, so a real Pull can be put back from its row (MYK9-2038). */
  putBackEntries?: ReadonlyMap<string, EntryManagementEntry> | undefined;
  /** The show's name, for the in-place Change handler sheet (MYK9-1940). */
  showName?: string | undefined;
}) {
  // Which class's actual-start editor is open; the header's Actual timing field and the Class started step share it.
  const [editingStart, setEditingStart] = useState<string | null>(null);
  // The class whose check-in question the secretary opened from the header (MYK9-2968).
  const [checkInOpenFor, setCheckInOpenFor] = useState<string | null>(null);
  const { ref: workRef, width: workWidth } = useElementWidth();
  const tallWindow = useMediaQuery(FULL_CHECKLIST_HEIGHT_QUERY);
  const checkInFolded = checkInOpenFor !== focused?.id;
  if (!focused || !sourceClass || !trial) {
    return (
      <aside className="rounded-xl border bg-card p-6 text-sm text-muted-foreground">
        Pick a class from the schedule to see its work and paperwork.
      </aside>
    );
  }

  // The editor must not reopen on returning to a class.
  if (editingStart !== null && editingStart !== focused.id) setEditingStart(null);

  const { delayMinutes, offerDelay } = focusedClassDelay({
    sourceClass,
    trialDate: trial.date,
    timeZone,
  });
  const rowMenu = canManageShow
    ? {
        actions: new Map(focused.entryRows.map(row => [row.nodeId, row.actions])),
        showId,
        classId: focused.id,
        trialId: sourceClass.trialId,
        classLifecycle: focused.lifecycle.value,
        onCommand,
      }
    : undefined;
  const emptyReason = entriesEmptyReason(
    focused.entries,
    sourceClass.entryCount,
    focused.entriesHeld,
    focused.entriesFiltered
  );
  const unread = emptyReason === 'not-loaded';
  // The Run order menu hides itself below 2 entries, so its label does too.
  const runOrderEntryCount =
    sourceClass.runListCount ?? sourceClass.entryCount ?? focused.entryRows.length;
  const factsOf = (showJudge: boolean) =>
    buildFocusedClassFacts({
      focused,
      entryCount: sourceClass.entryCount ?? null,
      breakdown:
        entryBreakdownByClassId?.get(focused.id) ?? (entryBreakdownByClassId && NO_ENTRIES),
      showJudge,
      // The class's schedule card already says the count and the pending entries (MYK9-2143).
      showCount: !cardListed,
    });
  // Where the header pins (from lg), a laptop's height goes to the entries (MYK9-1989): the header
  // is one line of name and controls plus one line of values, and the checklist sits above the
  // entries (MYK9-2968). Below lg nothing pins and the card keeps its full layout.
  const compact = pinMode !== 'none';
  // The same rule as ClassChecklistSection's: a manager's complete class shows its scores there.
  const finished = canManageShow && sourceClass.lifecycle === 'complete';
  // Class settings live in Edit class (MYK9-2379), so the header says the judge itself unless
  // the class's card, beside it, already does.
  const facts = factsOf(!cardListed || !canManageShow);
  // Pinned, the header says the judge and the times beside the name even with the class's card in
  // view: the card scrolls away, the header stays (MYK9-2968, the approved mockup).
  const summaryParts = !compact
    ? []
    : focusedClassSummaryParts({
        facts: factsOf(true),
        expectedStart: expectedStartValue(sourceClass, timeZone),
        timing: actualTimingText(focused, sourceClass.lifecycle, timeZone),
      });

  const entriesSection = (
    // The query container for the table's Place column (MYK9-2968).
    <section aria-labelledby="focused-class-entries" className="[container-type:inline-size]">
      <h3
        id="focused-class-entries"
        // Compact: the table's column headings label it, so the kicker is for screen readers only.
        className={cn(
          'text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground',
          compact ? 'sr-only' : 'mb-2'
        )}
      >
        Entries in run order
      </h3>
      <HeldEntriesNotice
        showId={showId}
        classId={focused.id}
        className={focused.name}
        held={focused.heldEntries ?? []}
        allHeld={emptyReason === 'all-held'}
        canManageShow={canManageShow}
        classLifecycle={focused.lifecycle.value}
        onRefreshEntries={onRefreshEntries}
      />
      {emptyReason !== 'all-held' && (
        <ClassEntriesTable
          entries={focused.entries}
          className={focused.name}
          canChangeCheckIn={canManageShow}
          checkInFolded={checkInFolded}
          {...(onRefreshEntries && { onRefreshEntries })}
          {...(putBackEntries && { putBackEntries })}
          {...(showName && { showName })}
          hidden={focused.entriesHidden}
          unread={unread}
          filtered={emptyReason === 'filtered' ? focused.entriesFiltered : 0}
          // Managers only; the engine's per-entry answer, joined to the table by nodeId (MYK9-1798).
          rowMenu={rowMenu}
          // Managers only (MYK9-1872): drag a waiting dog's grip to change the run order.
          reorder={
            canManageShow && runOrder ? { showId, classId: focused.id, runOrder } : undefined
          }
        />
      )}
    </section>
  );
  const undoNotice = canManageShow && runOrder && (
    <RunOrderUndoNotice classId={focused.id} runOrder={runOrder} />
  );
  // Pinned (a laptop), the dog in the ring is said on the checklist's line, not in a tile of its
  // own, and the entries keep the window (MYK9-1989).
  const inRingInline = compact && !finished;
  // The checklist is one line where the space is short (MYK9-2968, owner 2026-12-12): a narrow
  // panel (a phone, or the Shows list and the schedule beside it), or a pinned panel in a window
  // too short to keep six entry rows in view under the full checklist. Elsewhere the bar has its
  // labels and the next step an area of its own.
  const lineChecklist =
    !finished &&
    ((workWidth !== null && workWidth < FULL_CHECKLIST_MIN_WIDTH) || (compact && !tallWindow));
  const work = (
    <div
      ref={workRef}
      className={inRingInline ? 'space-y-2' : 'space-y-5'}
      data-testid="focused-class-work"
      data-checklist={lineChecklist ? 'line' : 'full'}
    >
      {!inRingInline && <InRingTile entries={focused.entries} unread={unread} />}
      <ClassChecklistSection
        compact={lineChecklist}
        aside={inRingInline && <InRingInline entries={focused.entries} unread={unread} />}
        // Keyed by class: the "Show steps" state belongs to one class (MYK9-2380).
        key={focused.id}
        showId={showId}
        sourceClass={sourceClass}
        paperwork={focused.paperwork}
        timeZone={timeZone}
        onCommand={onCommand}
        printTrackingInUse={focused.printTrackingInUse}
        canManageShow={canManageShow}
        trialDate={trial.date}
        classLabel={focused.name}
        editingStart={editingStart}
        onEditingStartChange={setEditingStart}
      />
    </div>
  );

  return (
    <aside className="rounded-xl border bg-card text-card-foreground shadow-sm">
      {/* No overflow-hidden on the card: it would turn the card into the header's scroll
          container and the header would never pin. */}
      <FocusedClassHeader
        eyebrow={formatTrialIdentity(trial)}
        title={focused.name}
        facts={facts.join(' · ')}
        pinMode={pinMode}
        compact={compact}
        summary={
          <FocusedClassSummaryLine lifecycle={focused.lifecycle.value} parts={summaryParts} />
        }
        actions={
          canManageShow &&
          focused.lifecycle.value === 'not-started' &&
          checkInFolded && (
            <CheckInFoldButton
              classId={focused.id}
              entries={focused.entries}
              onOpen={() => {
                setCheckInOpenFor(focused.id);
                // The header pins while the entries scroll: bring the question it opened into view.
                requestAnimationFrame(() =>
                  document
                    .querySelector('[data-testid="class-check-in-choice"]')
                    ?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
                );
              }}
            />
          )
        }
        menu={
          <FocusedClassActionsMenu
            showId={showId}
            classId={focused.id}
            className={focused.name}
            canManageShow={canManageShow}
            offerDelay={offerDelay}
            delayMinutes={delayMinutes ?? undefined}
            runOrder={runOrder}
            runOrderEntryCount={runOrderEntryCount}
            editClass={editClass}
          />
        }
      />

      <div
        className={cn(
          'space-y-5',
          compact
            ? 'px-[min(1.25rem,6.25vw)] pb-[min(1.25rem,6.25vw)] pt-2'
            : 'p-[min(1.25rem,6.25vw)]',
          pinMode === 'panel'
            ? FOCUSED_CLASS_SCROLL_MARGIN_CLASS_IN_PANEL
            : pinMode === 'page'
              ? FOCUSED_CLASS_SCROLL_MARGIN_CLASS
              : ''
        )}
      >
        {finished ? (
          // A finished class's scores lead, so there is one list in view (MYK9-2693). The entries
          // stay one tap away, closed: their row menu (change handler, armband label, details) has
          // no other home here, and they stand in if the scores cannot be read.
          <>
            {work}
            <details className="group" data-testid="finished-class-entries">
              <summary className="flex min-h-11 cursor-pointer items-center text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                Entries and run order
                <ChevronDown
                  className="ml-2 h-4 w-4 -rotate-90 transition-transform group-open:rotate-0"
                  aria-hidden="true"
                />
              </summary>
              <div className="mt-2 space-y-3">
                {entriesSection}
                {undoNotice}
              </div>
            </details>
          </>
        ) : (
          <>
            {work}
            {entriesSection}
            {undoNotice}
          </>
        )}

        <FocusedClassRequirements
          key={focused.id}
          classId={focused.id}
          registryId={sourceClass.registryId ?? ''}
          timeZone={timeZone}
        />

        {attention.length > 0 && (
          <div className="space-y-2">
            {attention.map(item => (
              <div
                key={item.id}
                className="rounded-lg border border-destructive/30 bg-destructive/5 p-3"
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                  <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                    <div className="font-medium text-destructive">{item.label}</div>
                    <div className="mt-0.5 text-sm text-muted-foreground">{item.reason}</div>
                  </div>
                </div>
                {item.destination && (
                  <CockpitActionLink
                    destination={item.destination}
                    onCommand={onCommand}
                    // Secondary: the section's one filled button is the checklist's next step or
                    // the finished class's post bar (MYK9-3081).
                    variant="outline"
                    className="mt-3 h-auto min-h-11 w-full whitespace-normal"
                  >
                    {item.label}
                  </CockpitActionLink>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
