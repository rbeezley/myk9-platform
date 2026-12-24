/**
 * MYK9-3412: under the draw's result, the one undo it allows, or why there is none. The secretary must
 * say why; the server keeps the first draw and the reason.
 */
import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog/alert-dialog';
import { undoDrawErrorMessage, useUndoDraw, type DrawUndoStatus } from './drawUndo';

export function UndoDraw({ showId, status }: { showId: string; status: DrawUndoStatus }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const reasonId = useId();
  const undo = useUndoDraw(showId);
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;

  if (status.blocker !== null) {
    return <p className="text-sm text-muted-foreground">{status.blocker}</p>;
  }

  return (
    <div className="space-y-2">
      <Button
        variant="outline"
        className="min-h-11"
        disabled={undo.isPending || offline}
        onClick={() => setOpen(true)}
      >
        {undo.isPending ? 'Undoing the draw…' : 'Undo the draw'}
      </Button>
      {status.until && (
        <p className="text-sm text-muted-foreground">
          Possible once, until {new Date(status.until).toLocaleString()}.
        </p>
      )}
      {offline && (
        <p className="text-sm text-muted-foreground">
          You are offline. Reconnect to undo the draw.
        </p>
      )}
      {undo.isError && (
        <p className="text-sm text-destructive" role="alert">
          {undoDrawErrorMessage(undo.error)}
        </p>
      )}
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Undo the draw?</AlertDialogTitle>
            <AlertDialogDescription>
              Every place and waitlist spot this draw gave is removed, and the entries wait for the
              draw again. Fix the list, then run the draw again. You can do this once.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1">
            <Label htmlFor={reasonId}>Why are you undoing it?</Label>
            <Textarea
              id={reasonId}
              value={reason}
              maxLength={500}
              onChange={event => setReason(event.target.value)}
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={reason.trim() === ''}
              onClick={() => undo.mutate(reason.trim())}
            >
              Undo the draw
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
