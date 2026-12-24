/**
 * The sheet of actions for one class on the show page, shared by the By dog and By day rows
 * (MYK9-3463). Every item opens a dialog My Shows already uses.
 *
 * @module components/shows/tabs/showEntries/ClassActionsSheet
 */

import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { ClassRowRequirementsDialog } from '@/pages/MyEntriesPage/modules/ClassRowRequirementsDialog';
import type { ClassRowActions } from '@/pages/MyEntriesPage/modules/classRowActions';
import {
  asDogOrder,
  classRowWhen,
  classScopedView,
} from '@/pages/MyEntriesPage/modules/classRowView';
import { MyShowClassRowTools } from '@/pages/MyEntriesPage/modules/MyShowClassRowTools';
import type { MyShowClass } from '@/pages/MyEntriesPage/modules/groupEntriesByShow';
import type { MyEntry } from '@/pages/MyEntriesPage/modules/my-entries-types';
import { judgeLine } from '@/utils/classJudgeDisplay';

/** The line that says when a class runs and who judges it, plus its short discriminator. */
export function classRowFacts(cls: MyShowClass, showTrialNumber: boolean, judgeName?: string) {
  const { when, timeNotPosted, trialLabel, classWhen } = classRowWhen(cls, showTrialNumber);
  const facts = [
    ...when,
    ...(timeNotPosted ? ['Time not posted'] : []),
    ...(trialLabel ? [trialLabel] : []),
    ...(judgeName ? [judgeLine(judgeName)] : []),
  ].join(' · ');
  return { facts, classWhen };
}

export interface ClassActionsSheetProps {
  cls: MyShowClass;
  dogName: string;
  dogClassIds: ReadonlySet<string>;
  order: MyEntry | undefined;
  facts: string;
  classWhen: string;
  actions: ClassRowActions;
  showId: string;
  editableOrderIds: ReadonlySet<string>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenCheckIn: (order: MyEntry, cls: MyShowClass) => void;
  onEditEntry: (order: MyEntry) => void;
  onOpenReceipt: (order: MyEntry) => void;
  onLeaveClass: (cls: MyShowClass, classWhen: string) => void;
  onClassChanged: () => void | Promise<void>;
}

const SHEET_ITEM =
  'flex min-h-14 w-full items-center justify-between gap-3 border-b border-border px-1 text-left ' +
  'font-semibold text-foreground last:border-b-0 focus-visible:outline-none focus-visible:ring-2 ' +
  'focus-visible:ring-primary';

export function ClassActionsSheet({
  cls,
  dogName,
  dogClassIds,
  order,
  facts,
  classWhen,
  actions,
  showId,
  editableOrderIds,
  open,
  onOpenChange,
  onOpenCheckIn,
  onEditEntry,
  onOpenReceipt,
  onLeaveClass,
  onClassChanged,
}: ClassActionsSheetProps) {
  const [requirementsOpen, setRequirementsOpen] = useState(false);
  const dogOrder = asDogOrder(order, cls.id);
  const run = (action: () => void) => () => {
    onOpenChange(false);
    action();
  };

  return (
    <>
      <MyShowClassRowTools
        cls={cls}
        dogName={dogName}
        showId={showId}
        order={order}
        dogOrder={dogOrder}
        dogClassIds={dogClassIds}
        classWhen={classWhen}
        actions={actions}
        onOpenCheckIn={onOpenCheckIn}
        onChangeHandler={
          order && dogOrder && editableOrderIds.has(order.id)
            ? () => onEditEntry(classScopedView(dogOrder, cls.id))
            : undefined
        }
        onOpenRequirements={() => setRequirementsOpen(true)}
        onLeaveClass={onLeaveClass}
        onClassChanged={onClassChanged}
        renderMenu={items => (
          <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetContent side="bottom" className="mx-auto max-h-[85dvh] max-w-lg overflow-y-auto">
              <SheetHeader>
                <SheetTitle>
                  {dogName}: {cls.name}
                </SheetTitle>
                <SheetDescription>{facts}</SheetDescription>
              </SheetHeader>
              <div className="mt-3">
                {items.map(item => (
                  <button
                    key={item.id}
                    type="button"
                    aria-label={item.ariaLabel}
                    onClick={run(item.onSelect)}
                    className={SHEET_ITEM}
                  >
                    {item.label}
                    <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                  </button>
                ))}
                {order && (
                  <button
                    type="button"
                    onClick={run(() => onOpenReceipt(order))}
                    className={SHEET_ITEM}
                  >
                    Payment and receipt
                    <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                  </button>
                )}
              </div>
            </SheetContent>
          </Sheet>
        )}
      />
      {requirementsOpen && (
        <ClassRowRequirementsDialog cls={cls} onClose={() => setRequirementsOpen(false)} />
      )}
    </>
  );
}
