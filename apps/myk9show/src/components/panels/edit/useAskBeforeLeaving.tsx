import { useRef, useState, type ReactNode, type RefObject } from 'react';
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
import type { UnsavedCard } from './unsavedCards';

/** Where the secretary asked to go from Edit show; each words its own two buttons. */
export type LeaveDestination = 'trial' | 'judges' | 'moveTrials';

const BUTTONS: Record<LeaveDestination, { save: string; skip: string }> = {
  trial: { save: 'Save and open trial', skip: 'Open trial without saving' },
  judges: { save: 'Save and assign judges', skip: 'Assign judges without saving' },
  moveTrials: { save: 'Save and move trials', skip: 'Move trials without saving' },
};

// Full width and free to wrap, so the longest label stays inside the dialog on a phone.
const BUTTON = 'mt-0 h-auto min-h-11 w-full whitespace-normal px-4 py-2';

const listed = (labels: string[]) =>
  labels.length < 2 ? labels.join('') : `${labels.slice(0, -1).join(', ')} and ${labels.at(-1)}`;

interface AskBeforeLeavingOptions {
  control: RefObject<PanelLeaveControl | null>;
  /** Cards with their own Save that hold unsaved typing; Save Changes does not reach them. */
  cards: UnsavedCard[];
  /** Why Save Changes is held right now, or omitted. */
  saveBlockedReason?: string | undefined;
}

/**
 * MYK9-3680: going somewhere else from Edit show goes straight there when nothing is unsaved. With
 * unsaved typing it asks about saving. A card with its own Save is named, and the offer is to go to
 * it, because Save Changes would not keep what is in it.
 */
export function useAskBeforeLeaving({
  control,
  cards,
  saveBlockedReason,
}: AskBeforeLeavingOptions): [(to: LeaveDestination, leave: () => void) => void, ReactNode] {
  const [pending, setPending] = useState<{ to: LeaveDestination; leave: () => void } | null>(null);
  const goingToCard = useRef<HTMLElement | null>(null);

  const ask = (to: LeaveDestination, leave: () => void) => {
    goingToCard.current = null;
    if (control.current?.unsaved) setPending({ to, leave });
    else leave();
  };

  const answer = (run: (leave: () => void) => void) => {
    const leave = pending?.leave;
    setPending(null);
    if (leave) run(leave);
  };

  const showCard = () => {
    const target = cards[0]?.target() ?? null;
    goingToCard.current = target;
    setPending(null);
    target?.scrollIntoView?.({ block: 'center' });
  };

  const buttons = BUTTONS[pending?.to ?? 'trial'];
  const cardNames = listed([...new Set(cards.map(card => card.label))]);
  const dialog = (
    <AlertDialog open={pending !== null} onOpenChange={open => !open && setPending(null)}>
      <AlertDialogContent finalFocus={() => goingToCard.current ?? true}>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {cardNames ? `Save ${cardNames} first?` : 'Save your changes first?'}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {cardNames
              ? `What you typed in ${cardNames} is not saved. ${[...new Set(cards.map(card => card.how))].join(' ')}`
              : 'You changed something in Edit show and have not saved it.'}
            {!cardNames && saveBlockedReason ? ` ${saveBlockedReason}` : ''}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {/* Stacked at every width: three worded buttons do not fit one row. */}
        <AlertDialogFooter className="gap-2 sm:flex-col-reverse sm:space-x-0">
          <AlertDialogCancel className={BUTTON}>Stay here</AlertDialogCancel>
          <AlertDialogCancel
            className={BUTTON}
            onClick={() => answer(leave => control.current?.leaveNow(leave))}
          >
            {buttons.skip}
          </AlertDialogCancel>
          {cardNames ? (
            <AlertDialogAction className={BUTTON} onClick={showCard}>
              Take me there
            </AlertDialogAction>
          ) : (
            <AlertDialogAction
              className={BUTTON}
              disabled={Boolean(saveBlockedReason)}
              onClick={() => answer(leave => control.current?.saveThen(leave))}
            >
              {buttons.save}
            </AlertDialogAction>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
  return [ask, dialog];
}
