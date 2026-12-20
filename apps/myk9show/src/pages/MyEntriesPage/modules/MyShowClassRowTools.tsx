/**
 * The secondary line of a My Shows class row (MYK9-2988): change check-in, requirements and the
 * one "Change or leave this class" door (MYK9-3180), each labelled in words and at least 44px tall.
 *
 * @module MyEntriesPage/modules/MyShowClassRowTools
 */

import React from 'react';
import { ClassChangeRowControls } from './ClassChangeRowControls';
import { ClassDoorSheet } from './ClassDoorSheet';
import { classDoorButtonId } from './dogCardAnchor';
import type { ClassRowKind } from './myShowDogState';
import type { MyShowClass } from './groupEntriesByShow';
import type { MyEntry } from './my-entries-types';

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
  const hasDoor = canChange || canLeave;
  return (
    <span className="myk9-entries-class-tools">
      {CHANGEABLE.has(kind) && dogOrder && (
        <>
          <button
            type="button"
            onClick={() => onOpenCheckIn(dogOrder, cls)}
            aria-label={`Change check-in for ${dogName}, ${cls.name}`}
            className={LINK_CLASS}
          >
            Change check-in
          </button>
        </>
      )}
      {/* The one destructive verb on this page, anchored to the row that
            owns it. Muted rather than `text-destructive`: it sits beside a
            check-in control the exhibitor uses far more often, and the
            chooser it opens is where the consequences are stated. */}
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
      {hasDoor && (
        <>
          <button
            type="button"
            id={classDoorButtonId(cls.id)}
            onClick={() => setDoorOpen(true)}
            aria-haspopup="dialog"
            aria-label={
              classWhen
                ? `Change or leave this class: ${dogName}, ${cls.name}, ${classWhen}`
                : `Change or leave this class: ${dogName}, ${cls.name}`
            }
            className={LINK_CLASS}
          >
            Change or leave this class
          </button>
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
        </>
      )}
      {/* MYK9-2137: the same read-only Requirements view Ringside's class card opens. */}
      {cls.classId && !cls.unresolved && (
        <>
          <button
            type="button"
            onClick={() => onOpenRequirements()}
            aria-label={`Requirements for ${cls.name}`}
            aria-haspopup="dialog"
            className={LINK_CLASS}
          >
            Requirements
          </button>
        </>
      )}
    </span>
  );
};
