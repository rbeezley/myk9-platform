/**
 * The six steps. A modal dialog: the page is dimmed and cannot be clicked, so nothing in the tour
 * can change show data. Esc, the close button and "Skip tour" all leave.
 */
import { useEffect, useRef, type KeyboardEvent } from 'react';
import { Dialog } from '@base-ui/react/dialog';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { TOUR_STEPS } from './tourSteps';
import { useTourPosition } from './useTourPosition';
import { useWelcomeTourStore } from './welcomeTourStore';

export const CLOSE_CLASS =
  'absolute right-1.5 top-1.5 grid h-11 w-11 place-items-center rounded-md text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';

export function WelcomeTourSteps({ showId }: { showId: string }) {
  const index = useWelcomeTourStore(state => state.step);
  const { goTo, leaveNote, end } = useWelcomeTourStore.getState();
  const skip = () => leaveNote(showId);
  const step = TOUR_STEPS[index] ?? TOUR_STEPS[0]!;
  const last = index === TOUR_STEPS.length - 1;
  const card = useRef<HTMLDivElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const { spot, card: cardAt, phone } = useTourPosition(step, card);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, []);
  // The browser's Back is the one way past the dialog.
  useEffect(() => {
    window.addEventListener('popstate', end);
    return () => window.removeEventListener('popstate', end);
  }, [end]);
  // Back and Next move around the buttons; keep the keyboard on the way forward.
  useEffect(() => {
    next.current?.focus({ preventScroll: true });
  }, [index]);

  // Ctrl/Cmd K is global: without this the launcher opens, unseen, behind the dimming.
  useEffect(() => {
    const swallow = (event: globalThis.KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    window.addEventListener('keydown', swallow, true);
    return () => window.removeEventListener('keydown', swallow, true);
  }, []);

  const forward = () => (last ? end() : goTo(index + 1));
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'ArrowRight') forward();
    if (event.key === 'ArrowLeft' && index > 0) goTo(index - 1);
  };

  return (
    <Dialog.Root open onOpenChange={open => !open && skip()} disablePointerDismissal>
      <Dialog.Portal>
        {/* Catches clicks over the whole page, header included: nothing changes during the tour. */}
        <Dialog.Backdrop className="fixed inset-0 z-[200]" />
        <div
          aria-hidden="true"
          data-testid="tour-spotlight"
          className={cn(
            'pointer-events-none fixed z-[200] rounded-[10px]',
            'transition-all duration-200 motion-reduce:transition-none',
            'shadow-[0_0_0_9999px_rgba(20,12,8,0.56)] dark:shadow-[0_0_0_9999px_rgba(0,0,0,0.66)]',
            spot ? 'border-[3px] border-primary' : 'left-1/2 top-0 h-0 w-0'
          )}
          style={spot ? { ...spot } : undefined}
        />
        <Dialog.Popup
          ref={card}
          initialFocus={next}
          onKeyDown={onKeyDown}
          className={cn(
            'fixed z-[201] max-h-[calc(100dvh-24px)] overflow-y-auto rounded-2xl border border-border bg-card p-[18px] text-card-foreground shadow-xl focus:outline-none',
            phone ? 'inset-x-2.5 bottom-2.5' : 'w-[380px]'
          )}
          style={cardAt ?? undefined}
        >
          <Dialog.Close aria-label="Skip tour" className={CLOSE_CLASS}>
            <X className="h-5 w-5" aria-hidden="true" />
          </Dialog.Close>
          {/* Focus stays on Next, so the new step is announced from here. */}
          <div aria-live="polite" aria-atomic="true">
            <Dialog.Title className="mb-2 pr-9 text-xl font-semibold leading-tight">
              {step.title}
            </Dialog.Title>
            <Dialog.Description className="mb-4 text-base leading-normal text-muted-foreground">
              {(phone && step.phoneBody) || step.body}
            </Dialog.Description>
          </div>
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-2">
            <span className="whitespace-nowrap text-sm text-muted-foreground">
              {index + 1} of {TOUR_STEPS.length}
            </span>
            {!last && (
              <button
                type="button"
                onClick={skip}
                className="min-h-11 rounded-md px-1.5 text-[15px] text-muted-foreground underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                Skip tour
              </button>
            )}
            <span className="ml-auto" />
            {index > 0 && (
              <Button variant="outline" className="min-h-11" onClick={() => goTo(index - 1)}>
                Back
              </Button>
            )}
            <Button ref={next} className="min-h-11" onClick={forward}>
              {last ? 'Done' : 'Next'}
            </Button>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
