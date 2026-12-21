/**
 * The secondary controls of a My Shows class row: one labelled "Options" menu per class
 * (MYK9-3294, plan phase 2) holding Change check-in, the one "Change or leave this class" door
 * (MYK9-3180), Requirements (MYK9-2137) and, for an offered wait-list spot, Decline this spot
 * (`RowOfferDecline`). Every item opens a dialog or sheet that already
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
import type { ClassRowKind } from './myShowDogState';
import type { MyShowClass } from './groupEntriesByShow';
import type { MyEntry } from './my-entries-types';
import { RowOfferDeclineDialog, RowOfferDeclineError } from './RowOfferDecline';
import { useRowOffer } from './waitlistOfferContext';
import { isOfferPayableOnline } from './waitlistOfferState';

/** States that carry a "change" link into the existing check-in dialog. */
const CHANGEABLE: ReadonlySet<ClassRowKind> = new Set<ClassRowKind>([
  'at-gate',
  'come-to-gate',
  'conflict',
  'pulled',
  'checked-in',
]);

const LINK_BASE_CLASS =
  'inline-flex min-h-[44px] items-center rounded font-medium ' +
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2';

/** Brand link colour: "change" and "Check in". */
export const LINK_CLASS = `${LINK_BASE_CLASS} text-primary hover:underline`;

export interface MyShowClassRowToolsProps {
  cls: MyShowClass;
  kind: ClassRowKind;
  dogName: string;
  showId: string;
  order: MyEntry | undefined;
  /** The order seen as the dog that owns this row, or undefined. */
  dogOrder: MyEntry | undefined;
  dogClassIds: ReadonlySet<string>;
  /** Date and trial label: the discriminator the withdraw label and chooser name. */
  classWhen: string;
  canLeave: boolean;
  canChange: boolean;
  onOpenCheckIn: (order: MyEntry, cls: MyShowClass) => void;
  onOpenRequirements: () => void;
  /** Opens the entry editor for this class's order; absent when the order is no longer editable. */
  onChangeHandler?: (() => void) | undefined;
  onLeaveClass: (cls: MyShowClass, classWhen: string) => void;
  onClassChanged?: (() => void | Promise<void>) | undefined;
}

export const MyShowClassRowTools: React.FC<MyShowClassRowToolsProps> = ({
  cls,
  kind,
  dogName,
  showId,
  order,
  dogOrder,
  dogClassIds,
  classWhen,
  canLeave,
  canChange,
  onOpenCheckIn,
  onOpenRequirements,
  onChangeHandler,
  onLeaveClass,
  onClassChanged,
}) => {
  const [doorOpen, setDoorOpen] = React.useState(false);
  const [changeOpen, setChangeOpen] = React.useState(false);
  const [waiting, setWaiting] = React.useState(false);
  const [declineOpen, setDeclineOpen] = React.useState(false);
  // An offered wait-list spot is this row: Decline lives in its menu, payment in Needs your attention.
  const rowOffer = useRowOffer(cls.id);
  // Same guards the Wait list place had: only an open ONLINE offer (a mail-in spot is held by the
  // club, not by the online deadline), and never while its payment is starting.
  const canDecline =
    rowOffer !== null && isOfferPayableOnline(rowOffer.offer, rowOffer.actions.now);
  const isDeclining = rowOffer !== null && rowOffer.actions.decliningOfferId === rowOffer.offer.id;
  const isPaying =
    rowOffer !== null && rowOffer.actions.payingEntryId === rowOffer.offer.promotedEntryId;
  const hasDoor = canChange || canLeave;
  const canChangeCheckIn = CHANGEABLE.has(kind) && dogOrder !== undefined;
  const hasRequirements = Boolean(cls.classId) && !cls.unresolved;
  const rowName = classWhen ? `${dogName}, ${cls.name}, ${classWhen}` : `${dogName}, ${cls.name}`;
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
        {rowOffer && <RowOfferDeclineError offer={rowOffer.offer} actions={rowOffer.actions} />}
      </span>
      {/* Its own grid cell: at the right of the row on a wide screen, beside the date on a phone. */}
      <span className="myk9-entries-class-options">
        {(canChangeCheckIn || hasDoor || hasRequirements || canDecline) && (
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
              {canChangeCheckIn && dogOrder && (
                <DropdownMenuItem
                  onClick={() => onOpenCheckIn(dogOrder, cls)}
                  aria-label={`Change check-in for ${dogName}, ${cls.name}`}
                  className="min-h-[44px] cursor-pointer"
                >
                  Change check-in
                </DropdownMenuItem>
              )}
              {/* The one destructive door on this page, anchored to the class it acts on. The
                sheet it opens is where the consequences are stated. */}
              {hasDoor && (
                <DropdownMenuItem
                  onClick={() => setDoorOpen(true)}
                  aria-label={`Change or leave this class: ${rowName}`}
                  className="min-h-[44px] cursor-pointer"
                >
                  Change or leave this class
                </DropdownMenuItem>
              )}
              {/* MYK9-2137: the same read-only Requirements view Ringside's class card opens. */}
              {hasRequirements && (
                <DropdownMenuItem
                  onClick={() => onOpenRequirements()}
                  aria-label={`Requirements for ${cls.name}`}
                  className="min-h-[44px] cursor-pointer"
                >
                  Requirements
                </DropdownMenuItem>
              )}
              {canDecline && (
                <DropdownMenuItem
                  onClick={() => setDeclineOpen(true)}
                  disabled={isDeclining || isPaying}
                  aria-label={`Decline this spot: ${rowName}`}
                  className="min-h-[44px] cursor-pointer"
                >
                  {isDeclining ? 'Declining…' : 'Decline this spot'}
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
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
        {rowOffer && (
          <RowOfferDeclineDialog
            offer={rowOffer.offer}
            actions={rowOffer.actions}
            open={declineOpen}
            onOpenChange={setDeclineOpen}
          />
        )}
      </span>
    </>
  );
};
