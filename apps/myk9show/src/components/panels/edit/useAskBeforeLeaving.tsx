import { useState, type ReactNode, type RefObject } from 'react';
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
import type { PanelLeaveControl } from './usePanelLeaveControl';

/** Where the secretary asked to go from Edit show; each words its own two buttons. */
export type LeaveDestination = 'trial' | 'judges' | 'moveTrials';

// No `skip` for judges: the Assign judges panel opens only on a saved show (MYK9-3698).
const BUTTONS: Record<LeaveDestination, { save: string; skip?: string }> = {
  trial: { save: 'Save and open trial', skip: 'Open trial without saving' },
  judges: { save: 'Save and assign judges' },
  moveTrials: { save: 'Save and move trials', skip: 'Move trials without saving' },
};

// Full width and free to wrap, so the longest label stays inside the dialog on a phone.
const BUTTON = 'mt-0 h-auto min-h-11 w-full whitespace-normal px-4 py-2';

interface AskBeforeLeavingOptions {
  control: RefObject<PanelLeaveControl | null>;
  /** Why Save Changes is held right now, or omitted. */
  saveBlockedReason?: string | undefined;
}

/**
 * MYK9-3680: going somewhere else from Edit show goes straight there when nothing is unsaved. With
 * unsaved changes it asks about saving them.
 */
export function useAskBeforeLeaving({
  control,
  saveBlockedReason,
}: AskBeforeLeavingOptions): [(to: LeaveDestination, leave: () => void) => void, ReactNode] {
  const [pending, setPending] = useState<{ to: LeaveDestination; leave: () => void } | null>(null);

  const ask = (to: LeaveDestination, leave: () => void) => {
    if (control.current?.unsaved) setPending({ to, leave });
    else leave();
  };

  const answer = (run: (leave: () => void) => void) => {
    const leave = pending?.leave;
    setPending(null);
    if (leave) run(leave);
  };

  const buttons = BUTTONS[pending?.to ?? 'trial'];
  const dialog = (
    <AlertDialog open={pending !== null} onOpenChange={open => !open && setPending(null)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Save your changes first?</AlertDialogTitle>
          <AlertDialogDescription>
            You changed something in Edit show and have not saved it.
            {saveBlockedReason ? ` ${saveBlockedReason}` : ''}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {/* Stacked at every width: three worded buttons do not fit one row. */}
        <AlertDialogFooter className="gap-2 sm:flex-col-reverse sm:space-x-0">
          <AlertDialogCancel className={BUTTON}>Stay here</AlertDialogCancel>
          {buttons.skip && (
            <AlertDialogCancel
              className={BUTTON}
              onClick={() => answer(leave => control.current?.leaveNow(leave))}
            >
              {buttons.skip}
            </AlertDialogCancel>
          )}
          <AlertDialogAction
            className={BUTTON}
            disabled={Boolean(saveBlockedReason)}
            onClick={() => answer(leave => control.current?.saveThen(leave))}
          >
            {buttons.save}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
  return [ask, dialog];
}
