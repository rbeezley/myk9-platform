// Undo one "Mark as submitted" record (MYK9-2432, owner option 1).
//
// INTENT: a wrong tap on "Mark as submitted" must have a way out, or the Finish the show list,
// the close step and the deadline reminder all read the results as in when they are not. The
// undo is a written decision: the reason is required, and the record stays in the history with
// who, when and why. Only a record the secretary made by hand can be undone; an emailed file did
// reach the registry. Offered only to a viewer who can operate the show (the show's secretary, or
// a site admin for support); a club admin who reads the history does not see it. The server
// checks again (`withdraw_result_submission`).

import { useId, useState } from 'react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  useWithdrawResultSubmission,
  type ResultSubmissionRow,
} from '@/hooks/mutations/useResultSubmission';
import { useShowManageScope } from '@/hooks/useShowManageScope';
import { formatEntryDateTime } from '@/lib/format/dates';

/** The server refuses longer (`withdraw_result_submission`). */
const REASON_MAX_LENGTH = 500;

export function UndoSubmissionButton({
  row,
  onUndone,
}: {
  row: ResultSubmissionRow;
  onUndone?: (() => void) | undefined;
}) {
  const canOperate = useShowManageScope(row.show_id).canOperate;
  const { mutateAsync, isPending } = useWithdrawResultSubmission(row.show_id);
  const [isOpen, setIsOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const reasonId = useId();
  const hasReason = reason.trim().length > 0;
  const when = formatEntryDateTime(row.submitted_at) || row.submitted_at;

  const handleOpenChange = (open: boolean) => {
    if (isPending) return;
    setIsOpen(open);
    if (!open) {
      setReason('');
      setError(null);
    }
  };

  async function undo() {
    if (!hasReason) return;
    setError(null);
    try {
      await mutateAsync({ submissionId: row.id, reason: reason.trim() });
      setIsOpen(false);
      setReason('');
      onUndone?.();
    } catch (err) {
      const detail = err instanceof Error && err.message ? ` ${err.message}` : '';
      setError(`The record could not be undone.${detail}`);
    }
  }

  if (!canOperate) return null;

  return (
    <AlertDialog open={isOpen} onOpenChange={handleOpenChange}>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="min-h-11"
        onClick={() => setIsOpen(true)}
        data-testid="undo-submission-btn"
      >
        Undo
      </Button>
      <AlertDialogContent data-testid="undo-submission-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle>Undo this submission record?</AlertDialogTitle>
          <AlertDialogDescription>
            Only this {row.organization} record from {when} stops counting as submitted. Any other
            sends or records for this show stay as they are. This record stays in your history with
            your reason, and nothing is sent to {row.organization}.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="grid gap-1.5">
          <Label htmlFor={reasonId}>Why are you undoing it? (required)</Label>
          <Textarea
            id={reasonId}
            value={reason}
            onChange={event => setReason(event.target.value)}
            disabled={isPending}
            maxLength={REASON_MAX_LENGTH}
            rows={3}
            data-testid="undo-submission-reason"
          />
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
          {/* A plain button, not AlertDialogAction (which always closes): a refused undo keeps
              the dialog and the reason open. */}
          <Button
            onClick={() => void undo()}
            disabled={isPending || !hasReason}
            data-testid="undo-submission-confirm"
          >
            {isPending ? 'Undoing...' : 'Undo record'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
