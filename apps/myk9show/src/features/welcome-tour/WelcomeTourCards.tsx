/** The invitation and the "it is in Help" note: small cards that leave the page usable. */
import { useEffect } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAskQPanelStore } from '@/store/useAskQPanelStore';
import { CLOSE_CLASS, WelcomeTourSteps } from './WelcomeTourSteps';
import { useWelcomeTourStore } from './welcomeTourStore';

export interface WelcomeTourCardsProps {
  view: 'invite' | 'tour' | 'note';
  showId: string;
}

/** How many card layers are on screen, to tell leaving the page from React re-running effects. */
let onScreen = 0;

/** A card that leaves the screen is over: it must not come back on a later visit. */
function useEndOnLeave() {
  useEffect(() => {
    onScreen += 1;
    return () => {
      onScreen -= 1;
      queueMicrotask(() => {
        if (onScreen === 0) useWelcomeTourStore.getState().end();
      });
    };
  }, []);
}

const CARD_CLASS =
  'fixed z-40 max-h-[calc(100dvh-20px)] overflow-y-auto rounded-2xl border border-border bg-card p-[18px] text-card-foreground shadow-xl';
/** A bottom sheet on a phone, a corner card from `sm`. */
const CORNER_CLASS = 'inset-x-2.5 bottom-2.5 sm:inset-x-auto sm:bottom-5 sm:right-5 sm:w-[400px]';

function CloseButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label="Close" className={CLOSE_CLASS}>
      <X className="h-5 w-5" aria-hidden="true" />
    </button>
  );
}

export function WelcomeTourCards({ view, showId }: WelcomeTourCardsProps) {
  const { start, leaveNote, end } = useWelcomeTourStore.getState();
  useEndOnLeave();

  if (view === 'tour') return <WelcomeTourSteps showId={showId} />;

  if (view === 'note') {
    return (
      <div role="status" className={`${CARD_CLASS} ${CORNER_CLASS}`}>
        <CloseButton onClick={end} />
        <p className="mb-3 mr-9 text-base leading-normal">
          No problem. The tour is in <strong>Help</strong> whenever you want it. We won&apos;t ask
          again.
        </p>
        <Button
          variant="outline"
          className="min-h-11"
          onClick={() => {
            end();
            useAskQPanelStore.getState().open();
          }}
        >
          Show me where
        </Button>
      </div>
    );
  }

  const later = () => leaveNote(showId);
  return (
    <section aria-labelledby="welcome-tour-title" className={`${CARD_CLASS} ${CORNER_CLASS}`}>
      <CloseButton onClick={later} />
      <h2 id="welcome-tour-title" className="mb-2 pr-9 text-xl font-semibold leading-tight">
        Welcome to your Show Desk
      </h2>
      <p className="mb-4 text-base leading-normal text-muted-foreground">
        Would you like a quick look around? Under two minutes to see where to manage entries, run
        your show and finish your paperwork.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button className="min-h-11" onClick={() => start(showId)}>
          Take a quick tour
        </Button>
        <Button variant="outline" className="min-h-11" onClick={later}>
          Maybe later
        </Button>
      </div>
    </section>
  );
}
