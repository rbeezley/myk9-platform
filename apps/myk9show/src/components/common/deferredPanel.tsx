/**
 * A shell overlay (launcher, Message Center, Ask Q) whose code is not part of the first
 * download's startup file (MYK9-3359). It is fetched once the page is idle, or at once if
 * someone opens it first, then behaves exactly as if it had been imported: it mounts closed
 * and stays mounted. The service worker precaches the chunk, so it also loads offline.
 */
import { useEffect, useState, type ComponentType } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { RESTART_THE_APP_LABEL } from '@/lib/offlineCopy';
import { logger } from '@/services/LoggingService';
import { importWithRetry } from '@/utils/lazyWithRetry';

const IDLE_TIMEOUT_MS = 3000;

function whenIdle(run: () => void): () => void {
  if (typeof window.requestIdleCallback === 'function') {
    const handle = window.requestIdleCallback(run, { timeout: IDLE_TIMEOUT_MS });
    return () => window.cancelIdleCallback(handle);
  }
  const timer = window.setTimeout(run, 1);
  return () => window.clearTimeout(timer);
}

type DeferredProps<P> = P & {
  /** True while someone is asking for the panel: load now, and say so if it cannot. */
  requested: boolean;
  /** Closes the request, from the "did not open" message. */
  onDismiss: () => void;
};

export function deferredPanel<P extends object>(
  name: string,
  load: () => Promise<ComponentType<P>>
): ComponentType<DeferredProps<P>> {
  let cached: ComponentType<P> | null = null;

  function Deferred({ requested, onDismiss, ...props }: DeferredProps<P>) {
    const [Loaded, setLoaded] = useState<ComponentType<P> | null>(() => cached);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
      if (Loaded || failed) return;
      let live = true;
      const start = () => {
        importWithRetry(load).then(
          component => {
            cached = component;
            if (live) setLoaded(() => component);
          },
          (error: unknown) => {
            logger.error(`${name} did not load`, 'utils', {}, error as Error);
            if (live) setFailed(true);
          }
        );
      };
      let cancel: (() => void) | undefined;
      if (requested) start();
      else cancel = whenIdle(start);
      return () => {
        live = false;
        cancel?.();
      };
    }, [Loaded, failed, requested]);

    if (Loaded) return <Loaded {...(props as P)} />;
    if (!failed || !requested) return null;
    return (
      <Dialog open onOpenChange={open => !open && onDismiss()}>
        <DialogContent className="z-[70]">
          <DialogTitle>{name} did not open</DialogTitle>
          <DialogDescription>Try again, or restart the app.</DialogDescription>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setFailed(false)}>
              Try Again
            </Button>
            <Button variant="outline" onClick={() => window.location.reload()}>
              {RESTART_THE_APP_LABEL}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    );
  }
  Deferred.displayName = `Deferred(${name})`;
  return Deferred;
}
