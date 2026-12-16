/**
 * A section that is downloaded the first time it is shown, not at install (MYK9-3064). For
 * screens that only work online anyway, so they need not sit in every device's first download:
 * list the module's chunk name in ON_DEMAND_CHUNKS (scripts/check-bundle-budget.js).
 *
 * Until it has been shown online it renders nothing offline and does not ask for the code, so a
 * device that never opened it online is not shown a "not downloaded yet" message for a section
 * it could not use. Once shown, it stays mounted through a dropped signal. A download
 * that fails renders nothing too, rather than taking the surrounding page down; the service
 * worker's notice (onDemandChunkNotice.ts) offers to restart the app.
 */
import { Suspense, lazy, useState, type ComponentType } from 'react';
import { useIsOnline } from '@/hooks/useNetworkStatus';

function Nothing() {
  return null;
}

export function onDemandOnline<P extends object>(
  name: string,
  load: () => Promise<ComponentType<P>>
): ComponentType<P> {
  const Loaded = lazy(() =>
    load().then(
      component => ({ default: component }),
      () => ({ default: Nothing as ComponentType<P> })
    )
  );
  function OnDemandOnline(props: P) {
    const isOnline = useIsOnline();
    // Once shown online it stays mounted when the signal drops, so nothing typed in it is lost;
    // the section's own offline handling takes over.
    const [shown, setShown] = useState(isOnline);
    if (isOnline && !shown) setShown(true);
    if (!shown && !isOnline) return null;
    return (
      <Suspense fallback={null}>
        <Loaded {...props} />
      </Suspense>
    );
  }
  OnDemandOnline.displayName = `OnDemandOnline(${name})`;
  return OnDemandOnline;
}
