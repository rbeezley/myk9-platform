import { useState, type ReactNode } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

/**
 * Asks before a link takes the secretary out of Edit show (MYK9-3661). It asks every time: the
 * panel holds several cards with their own Save, and asking always is what cannot lose one.
 */
export function useAskBeforeLeaving(): [(leave: () => void) => void, ReactNode] {
  const [leave, setLeave] = useState<(() => void) | null>(null);
  const dialog = (
    <AlertDialog open={leave !== null} onOpenChange={open => !open && setLeave(null)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Leave Edit show?</AlertDialogTitle>
          <AlertDialogDescription>
            Anything you typed and did not save will be lost.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Stay here</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              setLeave(null);
              leave?.();
            }}
          >
            Leave
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
  return [next => setLeave(() => next), dialog];
}
