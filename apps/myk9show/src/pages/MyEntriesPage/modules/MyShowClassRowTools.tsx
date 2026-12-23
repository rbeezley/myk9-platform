/**
 * The secondary controls of a My Shows class row: one labelled "Options" menu per class
 * (MYK9-3294, plan phase 2) holding Change check-in, the one "Change or leave this class" door
 * (MYK9-3180) and Requirements (MYK9-2137). Every item opens a dialog or sheet that already
 * existed; the menu only collapses three links per row into one control. The row's own Check in
 * action and the class change waiting line stay on the row. The menu has its own grid cell
 * (`.myk9-entries-class-options`) so it sits at the row's end instead of adding a line.
 *
 * @module MyEntriesPage/modules/MyShowClassRowTools
 */

import React from 'react';
import { MoreHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ClassChangeRowControls } from './ClassChangeRowControls';
import { ClassDoorSheet } from './ClassDoorSheet';
import { classDoorButtonId } from './dogCardAnchor';
import type { ClassRowActions } from './classRowActions';
import type { MyShowClass } from './groupEntriesByShow';
import type { MyEntry } from './my-entries-types';

const LINK_BASE_CLASS =
  'inline-flex min-h-[44px] items-center rounded font-medium ' +
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2';

/** Brand link colour: "change" and "Check in". */
export const LINK_CLASS = `${LINK_BASE_CLASS} text-primary hover:underline`;

export interface MyShowClassRowToolsProps {
  cls: MyShowClass;
  /** What this row offers (`classRowActions`). */
  actions: ClassRowActions;
  dogName: string;
  showId: string;
  order: MyEntry | undefined;
  /** The order seen as the dog that owns this row, or undefined. */
  dogOrder: MyEntry | undefined;
  dogClassIds: ReadonlySet<string>;
  /** Date and trial label: the discriminator the withdraw label and chooser name. */
  classWhen: string;
  onOpenCheckIn: (order: MyEntry, cls: MyShowClass) => void;
  onOpenRequirements: () => void;
  /** Opens the entry editor for this class's order; absent when the order is no longer editable. */
  onChangeHandler?: (() => void) | undefined;
  onLeaveClass: (cls: MyShowClass, classWhen: string) => void;
  onClassChanged?: (() => void | Promise<void>) | undefined;
  /**
   * Draws the items in place of the Options menu (the show page's class sheet, MYK9-3365).
   * The dialogs those items open stay here.
   */
  renderMenu?: ((items: readonly ClassRowTool[]) => React.ReactNode) | undefined;
}

export interface ClassRowTool {
  id: 'check-in' | 'door' | 'requirements';
  label: string;
  ariaLabel: string;
  onSelect: () => void;
}

export const MyShowClassRowTools: React.FC<MyShowClassRowToolsProps> = ({
  cls,
  actions,
  dogName,
  showId,
  order,
  dogOrder,
  dogClassIds,
  classWhen,
  onOpenCheckIn,
  onOpenRequirements,
  onChangeHandler,
  onLeaveClass,
  onClassChanged,
  renderMenu,
}) => {
  const [doorOpen, setDoorOpen] = React.useState(false);
  const [changeOpen, setChangeOpen] = React.useState(false);
  const [waiting, setWaiting] = React.useState(false);
  const { leave: canLeave, changeClass: canChange, requirements: hasRequirements } = actions;
  const hasDoor = canChange || canLeave;
  const canChangeCheckIn = actions.changeCheckIn && dogOrder !== undefined;
  const rowName = classWhen ? `${dogName}, ${cls.name}, ${classWhen}` : `${dogName}, ${cls.name}`;
  const items: ClassRowTool[] = [];
  if (canChangeCheckIn && dogOrder) {
    items.push({
      id: 'check-in',
      label: 'Change check-in',
      ariaLabel: `Change check-in for ${dogName}, ${cls.name}`,
      onSelect: () => onOpenCheckIn(dogOrder, cls),
    });
  }
  // The one destructive door on this page, anchored to the class it acts on. The sheet it opens
  // is where the consequences are stated.
  if (hasDoor) {
    items.push({
      id: 'door',
      label: 'Change or leave this class',
      ariaLabel: `Change or leave this class: ${rowName}`,
      onSelect: () => setDoorOpen(true),
    });
  }
  // MYK9-2137: the same read-only Requirements view Ringside's class card opens.
  if (hasRequirements) {
    items.push({
      id: 'requirements',
      label: 'Requirements',
      ariaLabel: `Requirements for ${cls.name}`,
      onSelect: onOpenRequirements,
    });
  }
  return (
    <>
      <span className="myk9-entries-class-tools">
        {/* The class change words (waiting, declined) stay on the row; its sheet is opened from
          the door below (MYK9-3180). */}
        <ClassChangeRowControls
          cls={cls}
          dogName={dogName}
          showId={showId}
          dogClassIds={dogClassIds}
          allowSameDayMoveUps={order?.allowSameDayMoveUps}
          canChange={canChange}
          onChanged={onClassChanged}
          sheetOpen={changeOpen}
          onSheetOpenChange={setChangeOpen}
          onWaitingChange={setWaiting}
        />
      </span>
      {/* Its own grid cell: at the right of the row on a wide screen, beside the date on a phone. */}
      <span className="myk9-entries-class-options">
        {renderMenu ? (
          renderMenu(items)
        ) : items.length > 0 ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild nativeButton>
              {/* Keeps the door's id: the leave dialog returns focus here (dogCardAnchor). */}
              <Button
                type="button"
                variant="outline"
                id={classDoorButtonId(cls.id)}
                aria-label={`Options for ${rowName}`}
                className="min-h-[44px] min-w-[44px] gap-1.5"
              >
                <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                {/* The word goes on the narrowest phones so the date keeps its line. */}
                <span className="myk9-entries-class-options-label">Options</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-64">
              {items.map(item => (
                <DropdownMenuItem
                  key={item.id}
                  onClick={item.onSelect}
                  aria-label={item.ariaLabel}
                  className="min-h-[44px] cursor-pointer"
                >
                  {item.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
        {hasDoor && (
          <ClassDoorSheet
            open={doorOpen}
            onOpenChange={setDoorOpen}
            dogName={dogName}
            className={cls.name}
            classWhen={classWhen}
            onMoveClass={canChange && !waiting ? () => setChangeOpen(true) : undefined}
            onChangeHandler={onChangeHandler}
            onTakeOut={canLeave ? () => onLeaveClass(cls, classWhen) : undefined}
          />
        )}
      </span>
    </>
  );
};
