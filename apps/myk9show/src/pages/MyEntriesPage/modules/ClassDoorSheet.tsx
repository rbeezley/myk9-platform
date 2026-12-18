/**
 * "Change or leave this class" (MYK9-3180, C11): the one door on a My Shows class row for
 * moving up, changing the handler and taking the dog out. Each choice says in plain words what
 * it does, so someone moving up cannot withdraw by mistake. It only routes: the change-class
 * sheet, the entry editor and the Pull/Withdraw chooser keep their own confirm steps and the
 * club's own refund text.
 *
 * @module MyEntriesPage/modules/ClassDoorSheet
 */

import React from 'react';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';

export interface ClassDoorSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  dogName: string;
  className: string;
  /** Date and trial label, so two same-named classes can be told apart. */
  classWhen: string;
  onMoveClass?: (() => void) | undefined;
  onChangeHandler?: (() => void) | undefined;
  onTakeOut?: (() => void) | undefined;
}

interface DoorOptionProps {
  title: string;
  body: string;
  onChoose: () => void;
}

const DoorOption: React.FC<DoorOptionProps> = ({ title, body, onChoose }) => (
  <button
    type="button"
    onClick={onChoose}
    className="flex min-h-16 w-full flex-col items-start gap-1 rounded-xl border border-border bg-card p-4 text-left hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
  >
    <span className="text-base font-semibold text-foreground">{title}</span>
    <span className="text-sm text-muted-foreground">{body}</span>
  </button>
);

export const ClassDoorSheet: React.FC<ClassDoorSheetProps> = ({
  open,
  onOpenChange,
  dogName,
  className,
  classWhen,
  onMoveClass,
  onChangeHandler,
  onTakeOut,
}) => {
  const choose = (action: () => void) => () => {
    onOpenChange(false);
    action();
  };
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Change or leave this class</SheetTitle>
          <SheetDescription>
            {dogName}, {className}
            {classWhen ? `, ${classWhen}` : ''}. Nothing changes until you confirm on the next
            screen.
          </SheetDescription>
        </SheetHeader>
        <div className="flex flex-col gap-3 px-4 pb-4">
          {(onMoveClass || onChangeHandler) && (
            <>
              <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                Keep {dogName} in the show
              </p>
              {onMoveClass && (
                <DoorOption
                  title="Move to a different class"
                  body={`Ask the secretary to move ${dogName} to another class, such as Advanced. ${dogName} is not withdrawn. The next screen shows the fee difference when it is available.`}
                  onChoose={choose(onMoveClass)}
                />
              )}
              {onChangeHandler && (
                <DoorOption
                  title={`Change who handles ${dogName}`}
                  body="Same class, different handler. No fee change."
                  onChoose={choose(onChangeHandler)}
                />
              )}
            </>
          )}
          {onTakeOut && (
            <>
              <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                Take {dogName} out
              </p>
              <DoorOption
                title={`Pull or withdraw ${dogName}`}
                body={`${dogName} will not run in this class. You choose Pull or Withdraw next; that screen shows the club's refund policy when it can be loaded. Refunds are at the club's discretion.`}
                onChoose={choose(onTakeOut)}
              />
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
};
