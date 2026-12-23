import {
  DndContext,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { useState } from 'react';
import { Link } from 'react-router-dom';

import { cn } from '@/lib/utils';
import { ListKeyboardSensor } from './listKeyboardSensor';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

import { StatusPill } from './StatusPill';
import { ArmbandBadge } from '@/components/common/ArmbandBadge';
import { ClassEntryResultCell } from './ClassEntryResultCell';
import { ClassCheckInCell } from './ClassCheckInCell';
import { ClassCheckInChoice } from './ClassCheckInChoice';
import { useClassCheckIn } from './useClassCheckIn';
import { ClassEntryRowMenu } from './ClassEntryRowMenu';
import { ChangeHandlerSheet } from './ChangeHandlerSheet';
import { entryEditHref } from './entryRowLinks';
import { useMarkEntryAbsent } from './useMarkEntryAbsent';
import { dayOfDogLabel } from '../dayOfMessages';
import { ClassPrintPanel } from './ClassPrintPanel';
import type {
  CockpitLifecycle,
  SecretaryCockpitPaperwork,
  SecretaryCockpitEntryAction,
  SecretaryCockpitRunOrderControls,
} from './secretaryCockpitTypes';
export { InRingTile } from './InRingTile';
import { SortableClassEntryRow } from './SortableClassEntryRow';
import {
  PHONE_ARMBAND,
  PHONE_CHECK_IN,
  PHONE_DOG,
  PHONE_DOG_LINE,
  PHONE_GRIP_CELL,
  PHONE_HEAD,
  PHONE_MENU,
  PHONE_RESULT,
  PHONE_ROW,
  PHONE_ROW_WITH_GRIP,
  PHONE_RUN_STATUS,
  PHONE_TABLE,
  PHONE_TABLE_BODY,
} from './entriesPhoneLayout';
import { useRunOrderPlacement } from './useRunOrderPlacement';
import { Button } from '@/components/ui/button';
import {
  RUN_ORDER_DRAG_INSTRUCTIONS,
  dropPosition,
  movableEntries,
  runOrderAnnouncements,
} from './runOrderDrag';
import { runStatusDisplay, type SecretaryCockpitClassEntry } from './cockpitClassEntries';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import type { EntriesRefresh } from '@/components/entries/management/checkInDesk/entriesRefresh';
import { getCheckInDeskHref } from '@/components/entries/management/checkInDesk/checkInDeskRoutes';

// Tight cells and wrapping Dog and Handler keep the table inside the ~600px focus column; the
// scroll wrapper stays as the fallback for narrower ones. 4px above and below the 44-48px controls
// keeps a row at about 57px, so a laptop shows six of them under the pinned header (MYK9-1989).
// Tight rows so six show on a 1280x800 laptop (MYK9-2968); the 44px controls set the height.
const CELL = 'px-1 py-0.5 [@container(min-width:42rem)]:px-2';
// Place in line shows only where the entries section itself is wide enough (a container query on
// the section), so the Result column keeps its room beside the Shows list and the schedule.
const PLACE_COLUMN = 'hidden [@container(min-width:42rem)]:table-cell';
// The statuses stay on one line only where the section has the room; a phone lets them wrap.
const WIDE_NOWRAP = '[@container(min-width:42rem)]:whitespace-nowrap';
/** The grip and menu cells: the control fills the width, the same 4px above and below. */
const CONTROL_CELL = 'w-[min(2.75rem,max(44px,13.75vw))] px-0 py-0.5';
/** "#110 Hazel": how a dog is named in the grip, the announcements and the Undo summary. */
const dogLabel = dayOfDogLabel;
const NO_ACTIONS: readonly SecretaryCockpitEntryAction[] = [];
const LABEL_ITEMS: readonly SecretaryCockpitPaperwork[] = [
  { reportId: 'armband-labels', label: 'Armband labels', state: 'unknown' },
];

/**
 * Every entry in the class in run order with its run status (MYK9-1782). The last column holds
 * the per-dog menu (MYK9-1798), empty for a row with no allowed action.
 */
export function ClassEntriesTable({
  entries,
  className,
  canChangeCheckIn = false,
  checkInFolded = false,
  onRefreshEntries,
  putBackEntries,
  showName,
  hidden = 0,
  unread = false,
  held,
  filtered = 0,
  rowMenu,
  reorder,
}: {
  /**
   * Managers only (MYK9-1872): drag a waiting dog to a new run-order slot on this list. The class
   * id and the shared run-order controls (the same write and Undo the presets use).
   */
  reorder?:
    { showId: string; classId: string; runOrder: SecretaryCockpitRunOrderControls } | undefined;
  /**
   * Managers only (MYK9-1798): per entry (by nodeId) the actions the engine allows today, and the
   * runner for a chosen commandId (ShowDeskPanel.runCommand). One prop so a menu is never dead.
   */
  rowMenu?:
    | {
        actions: ReadonlyMap<string, readonly SecretaryCockpitEntryAction[]>;
        /** The show and class ids: Edit entry's link and Mark absent's write are keyed on them. */
        showId: string;
        classId: string;
        /** The class's trial: the print panel's scope. */
        trialId: string;
        classLifecycle: CockpitLifecycle | null;
        onCommand: (commandId: string) => void;
      }
    | undefined;
  entries: readonly SecretaryCockpitClassEntry[];
  /** The class's name, for the Check-in picker and the Pull it can lead to. */
  className: string;
  /** Managers only: the Check-in cell opens the Check-in desk's status picker (MYK9-1797). */
  canChangeCheckIn?: boolean;
  /** The check-in question waits behind the class header's button (MYK9-2968). */
  checkInFolded?: boolean;
  /** Re-reads the page's entries after a write, so the table speaks for the stored status. */
  onRefreshEntries?: EntriesRefresh;
  /** The stored entries by id, so a real Pull can be put back from its row (MYK9-2038). */
  putBackEntries?: ReadonlyMap<string, EntryManagementEntry>;
  showName?: string | undefined;
  /** Entries the data left out; said aloud so a capped list never reads as the whole class. */
  hidden?: number;
  /** The entries have not been read; an empty list then is not "no entries". */
  unread?: boolean;
  /** Every entry is held for a registration number: said with its count and a link to them. */
  held?: { count: number; href: string } | undefined;
  /** The class counts none, but this many rows were moved out or not accepted. */
  filtered?: number;
}) {
  const checkIn = useClassCheckIn(
    entries,
    className,
    canChangeCheckIn,
    onRefreshEntries,
    putBackEntries
  );
  const [labelEntryId, setLabelEntryId] = useState<string | null>(null);
  const [handlerEntryId, setHandlerEntryId] = useState<string | null>(null);
  const markAbsent = useMarkEntryAbsent({
    classId: rowMenu?.classId ?? '',
    className,
    onRefreshEntries,
  });
  // Who can move comes from the placement model the write uses, never from this table's states.
  const placement = useRunOrderPlacement(
    reorder?.showId ?? '',
    reorder?.classId ?? '',
    reorder !== undefined && entries.length > 0
  );
  const movable =
    reorder && placement.waitingIds
      ? // A Pending entry is waiting in the placement model but has no place in line (MYK9-2388).
        movableEntries(entries, placement.waitingIds).filter(entry => entry.state !== 'pending')
      : [];
  const canReorder = reorder !== undefined && movable.length >= 2;
  const movableIds = movable.map(entry => entry.nodeId);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
    // Not the stock KeyboardSensor: it lost ArrowDown presses inside the sticky panel (MYK9-1902).
    useSensor(ListKeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );
  const onDragEnd = (event: DragEndEvent) => {
    if (!reorder || reorder.runOrder.isAutoSorting) return;
    const activeId = String(event.active.id);
    const toPosition = dropPosition(movableIds, activeId, event.over && String(event.over.id));
    const moved = movable.find(entry => entry.nodeId === activeId);
    if (toPosition === null || !moved) return;
    const over = movable.find(entry => entry.nodeId === String(event.over?.id));
    if (!over) return;
    // The dog dropped on, not a number: the write resolves the slot against its own fresh read.
    reorder.runOrder.onPlaceEntry({
      classId: reorder.classId,
      entryId: moved.entryId,
      overEntryId: over.entryId,
      entryLabel: dogLabel(moved),
    });
  };
  const hiddenNote = hidden > 0 && (
    <p className="mt-2 text-xs text-muted-foreground" data-testid="class-entries-hidden">
      {hidden} more {hidden === 1 ? 'entry is' : 'entries are'} not shown here.
    </p>
  );
  if (entries.length === 0) {
    return (
      <>
        <p
          className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground"
          data-testid="class-entries-empty"
        >
          {held ? (
            <>
              {held.count === 1
                ? 'The 1 entry is waiting for a registration number.'
                : `All ${held.count} entries are waiting for a registration number.`}{' '}
              <Link to={held.href} className="font-medium text-foreground underline">
                Add the numbers
              </Link>
            </>
          ) : filtered > 0 ? (
            `No entries on the run list. ${filtered} ${filtered === 1 ? 'entry was' : 'entries were'} moved out or not accepted.`
          ) : unread ? (
            'The entries for this class have not loaded yet.'
          ) : (
            'No entries in this class yet.'
          )}
        </p>
        {hiddenNote}
      </>
    );
  }
  const movableSet = new Set(movableIds);
  const table = (
    <Table
      scrollAreaLabel="Entries in run order"
      data-testid="class-entries-table"
      role="table"
      className={PHONE_TABLE}
    >
      <TableHeader role="rowgroup" className={PHONE_HEAD}>
        <TableRow role="row">
          {canReorder && (
            <TableHead role="columnheader" className="w-11 px-0">
              <span className="sr-only">Move</span>
            </TableHead>
          )}
          {/* Place hides on a phone, and the handler rides under the dog, so the statuses fit
              without sideways scrolling (MYK9-2968). */}
          <TableHead role="columnheader" className={cn(CELL, PLACE_COLUMN, 'w-8')}>
            #
          </TableHead>
          <TableHead role="columnheader" className={CELL}>
            Armband
          </TableHead>
          <TableHead role="columnheader" className={CELL}>
            Dog
          </TableHead>
          <TableHead role="columnheader" className={CELL}>
            Check-in
          </TableHead>
          <TableHead role="columnheader" className={CELL}>
            Run status
          </TableHead>
          <TableHead role="columnheader" className={CELL}>
            Result
          </TableHead>
          <TableHead role="columnheader" className="w-11 px-0">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody role="rowgroup" className={PHONE_TABLE_BODY}>
        {entries.map(entry => {
          const run = runStatusDisplay(entry);
          const cells = (
            <>
              <TableCell className={cn(CELL, PLACE_COLUMN, 'tabular-nums text-muted-foreground')}>
                {entry.place ?? ''}
              </TableCell>
              <TableCell
                role="cell"
                data-testid="class-entry-armband"
                className={cn(CELL, PHONE_ARMBAND)}
              >
                <ArmbandBadge armband={entry.armband} plain className="h-8 min-w-8" />
              </TableCell>
              <TableCell role="cell" className={cn(CELL, PHONE_DOG)}>
                <div className={PHONE_DOG_LINE}>
                  <div className="font-medium leading-5" data-testid="class-entry-dog-name">
                    {entry.dogName}
                  </div>
                  {(entry.breed || entry.handler) && (
                    // One short line that gives way first, so the Result column keeps its room.
                    <div
                      className="min-w-0 max-w-[11rem] truncate text-xs leading-4 text-muted-foreground max-lg:[@container(width<42rem)]:max-w-none"
                      title={[entry.breed, entry.handler].filter(Boolean).join(' · ')}
                    >
                      {[entry.breed, entry.handler].filter(Boolean).join(' · ')}
                    </div>
                  )}
                </div>
              </TableCell>
              <TableCell role="cell" className={cn(CELL, WIDE_NOWRAP, PHONE_CHECK_IN)}>
                <ClassCheckInCell entry={entry} checkIn={checkIn} />
              </TableCell>
              <TableCell role="cell" className={cn(CELL, WIDE_NOWRAP, PHONE_RUN_STATUS)}>
                <StatusPill label={run.label} kind={run.kind} outlined={run.outlined ?? false} />
              </TableCell>
              <TableCell role="cell" className={cn(CELL, PHONE_RESULT)}>
                <ClassEntryResultCell entry={entry} />
              </TableCell>
              <TableCell role="cell" className={cn('px-0 py-0.5', PHONE_MENU)}>
                {rowMenu && (
                  <ClassEntryRowMenu
                    entry={entry}
                    editEntryHref={entryEditHref(rowMenu.showId, entry.entryId)}
                    classId={rowMenu.classId}
                    onMarkAbsent={markAbsent.request}
                    onPrintLabel={entry => setLabelEntryId(entry.entryId)}
                    classLifecycle={rowMenu.classLifecycle}
                    onChangeHandler={
                      putBackEntries?.has(entry.entryId)
                        ? row => setHandlerEntryId(row.entryId)
                        : undefined
                    }
                    actions={rowMenu.actions.get(entry.nodeId) ?? NO_ACTIONS}
                    onCommand={rowMenu.onCommand}
                  />
                )}
              </TableCell>
            </>
          );
          if (canReorder && movableSet.has(entry.nodeId)) {
            return (
              <SortableClassEntryRow
                key={entry.nodeId}
                id={entry.nodeId}
                label={`Drag ${dogLabel(entry)} to change run order`}
                disabled={reorder?.runOrder.isAutoSorting ?? false}
                className={cn(PHONE_ROW, PHONE_ROW_WITH_GRIP)}
                gripCellClassName={PHONE_GRIP_CELL}
              >
                {cells}
              </SortableClassEntryRow>
            );
          }
          return (
            <TableRow
              key={entry.nodeId}
              data-testid="class-entry-row"
              data-entry-state={entry.state}
              role="row"
              className={cn(
                PHONE_ROW,
                canReorder && PHONE_ROW_WITH_GRIP,
                entry.state === 'pending' && 'text-muted-foreground'
              )}
            >
              {canReorder && (
                <TableCell role="cell" className={cn(CONTROL_CELL, PHONE_GRIP_CELL)} />
              )}
              {cells}
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
  const loadError = reorder !== undefined && placement.isError && (
    <div
      role="alert"
      className="mb-2 flex items-center justify-between gap-3 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm"
    >
      <span className="text-destructive">Couldn&rsquo;t load the run order.</span>
      <Button type="button" variant="outline" size="touch" onClick={placement.retry}>
        Try again
      </Button>
    </div>
  );
  return (
    <>
      {loadError}
      {/* The class's Needs attention question, answered here (MYK9-2829). Only before it starts:
          the schedule card's "not checked in" line is shown for the same classes. */}
      {canChangeCheckIn && rowMenu?.classLifecycle === 'not-started' && (
        <ClassCheckInChoice
          entries={entries}
          classId={rowMenu.classId}
          checkInDeskHref={getCheckInDeskHref({ showId: rowMenu.showId, notCheckedIn: true })}
          checkIn={checkIn}
          folded={checkInFolded}
        />
      )}
      {canReorder ? (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={onDragEnd}
          accessibility={{
            announcements: runOrderAnnouncements(
              movable.map(item => ({ id: item.nodeId, label: dogLabel(item) }))
            ),
            screenReaderInstructions: { draggable: RUN_ORDER_DRAG_INSTRUCTIONS },
          }}
        >
          <SortableContext items={movableIds} strategy={verticalListSortingStrategy}>
            {table}
          </SortableContext>
        </DndContext>
      ) : (
        table
      )}
      {hiddenNote}
      {checkIn.dialogs}
      {rowMenu && (
        <ChangeHandlerSheet
          entry={handlerEntryId ? (putBackEntries?.get(handlerEntryId) ?? null) : null}
          onClose={() => setHandlerEntryId(null)}
          onRefreshEntries={onRefreshEntries}
          showName={showName}
        />
      )}
      {rowMenu && (
        // The one print panel, opened on this dog's armband label (MYK9-2073).
        <ClassPrintPanel
          open={labelEntryId !== null}
          showId={rowMenu.showId}
          trialId={rowMenu.trialId}
          classId={rowMenu.classId}
          classLabel={className}
          items={LABEL_ITEMS}
          presetEntryId={labelEntryId ?? undefined}
          onClose={() => setLabelEntryId(null)}
        />
      )}
    </>
  );
}
