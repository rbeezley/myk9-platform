/**
 * "Undo merge…" on a merged record's page (MYK9-2886). Says which record this one was folded
 * into and why, asks why it is being undone, and undoes it. Rows changed after the merge, and
 * rows added to the kept record since, stay where they are; the undo keeps that list with the
 * merge and the person page shows it (UndoReportCard), so closing this sheet or a refresh
 * never loses it.
 */
import { useState } from 'react';
import { toast } from 'sonner';
import { Loader2, Undo2 } from 'lucide-react';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@myk9/ui';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { getUserFriendlyError } from '@/utils/errorMessages';
import { formatShortDate } from '@/lib/format/dates';
import type { LiveMerge } from './useUndoMerge';
import { useUndoMerge } from './useUndoMerge';

const REASON_MAX = 1000;

interface UndoMergeSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  merge: LiveMerge;
  personName: string;
}

export function UndoMergeSheet({ open, onOpenChange, merge, personName }: UndoMergeSheetProps) {
  const [reason, setReason] = useState('');
  const undo = useUndoMerge();

  const close = (next: boolean) => {
    if (!next) {
      setReason('');
      undo.reset();
    }
    onOpenChange(next);
  };

  const run = () => {
    if (!reason.trim() || undo.isPending) return;
    undo.mutate(
      { mergeId: merge.id, reason: reason.trim() },
      {
        onSuccess: done => {
          const toCheck = done.leftInPlace.length + done.addedSince.length;
          if (toCheck === 0) {
            toast.success(`${personName} is a separate record again.`);
          } else {
            toast.warning(
              `${personName} is a separate record again. ${toCheck} item(s) stayed with ${merge.keptName}; they are listed on this page.`
            );
          }
          close(false);
        },
      }
    );
  };

  return (
    <Sheet open={open} onOpenChange={close}>
      <SheetContent size="lg">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-3">
            <Undo2 className="h-6 w-6" aria-hidden />
            Undo merge
          </SheetTitle>
          <SheetDescription>
            {personName} was merged into {merge.keptName} on {formatShortDate(merge.mergedAt)}. Undo
            puts back what moved, unless it was changed after the merge.
          </SheetDescription>
        </SheetHeader>
        <SheetBody>
          <div className="space-y-6">
            <p className="text-sm">
              <span className="text-muted-foreground">Reason given for the merge: </span>
              {merge.reason}
            </p>

            <div className="space-y-2">
              <Label htmlFor="undo-merge-reason">Why are you undoing this merge?</Label>
              <Textarea
                id="undo-merge-reason"
                value={reason}
                maxLength={REASON_MAX}
                onChange={event => setReason(event.target.value)}
                placeholder="For example: these are two different people"
              />
            </div>

            {undo.isError && (
              <p role="alert" className="text-sm text-destructive">
                {getUserFriendlyError(undo.error, 'The undo did not run. Nothing was changed.')}
              </p>
            )}
          </div>
        </SheetBody>
        <SheetFooter>
          <Button variant="outline" onClick={() => close(false)}>
            Close
          </Button>
          <Button disabled={!reason.trim() || undo.isPending} onClick={run}>
            {undo.isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            Undo merge
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
