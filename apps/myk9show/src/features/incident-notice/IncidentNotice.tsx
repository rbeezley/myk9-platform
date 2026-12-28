import { useLayoutEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { isRingsidePath } from '@/features/at-show/menu/ringsideReturnStore';
import { useIsGuestLanding } from '@/components/layout/useIsGuestLanding';
import { STATUS_PAGE_URL } from './incidentStatus';
import { useIncident } from './useIncident';

const HEIGHT_VAR = '--incident-notice-height';

/**
 * The "we know, here's the plan" notice. Mounted once in the app shell.
 *
 * INTENT: on a show morning everyone is told at once, in plain words, what is wrong and what
 * still works. It can be made smaller but never dismissed while the incident is posted.
 *
 * Under the fixed app header it is fixed too, above the header, and publishes its height so the
 * header, sidebar and sticky bars move down with it (index.css). On pages without that header
 * (ringside, the guest landing page) it sits in the page and scrolls away.
 */
export function IncidentNotice() {
  const incident = useIncident();
  const { pathname } = useLocation();
  const isGuestLanding = useIsGuestLanding();
  const inPage = isGuestLanding || isRingsidePath(pathname);
  const [smallFor, setSmallFor] = useState<string | null>(null);
  const [node, setNode] = useState<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (!node || inPage) return;
    const root = document.documentElement;
    const publish = () => root.style.setProperty(HEIGHT_VAR, `${node.offsetHeight}px`);
    publish();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(publish);
    observer?.observe(node);
    return () => {
      observer?.disconnect();
      root.style.removeProperty(HEIGHT_VAR);
    };
  }, [node, inPage]);

  if (!incident) return null;

  const small = smallFor === incident.postedAt;
  const posted = new Date(incident.postedAt).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

  return (
    <>
      <div
        ref={setNode}
        role="alert"
        className={`border-b border-warning bg-background text-foreground ${
          inPage
            ? // Clear of the fixed install banner, whose own spacer follows this in the page.
              'relative mt-[var(--pwa-install-height,0px)] mb-[calc(-1*var(--pwa-install-height,0px))]'
            : // Below the app's dialogs and sheets (z-50), which must never be covered.
              'fixed left-0 right-0 top-[calc(var(--practice-banner-height,0px)+var(--pwa-install-height,0px))] z-40'
        }`}
      >
        <div className="bg-warning/10 px-4 py-1 text-sm">
          <div className="flex items-center gap-2">
            <TriangleAlert aria-hidden className="size-4 shrink-0 text-warning" />
            <p className="min-w-0 flex-1 font-semibold">We know about a problem</p>
            <Button
              type="button"
              variant="ghost"
              className="min-h-11 shrink-0"
              aria-expanded={!small}
              onClick={() => setSmallFor(small ? null : incident.postedAt)}
            >
              {small ? 'Show' : 'Hide'}
            </Button>
          </div>
          {!small && (
            <div className="pb-1">
              <p className="whitespace-pre-line break-words">{incident.message}</p>
              <p>
                Offline scoring keeps saving on your device. Use the printed trial packet for run
                order and check-in.
              </p>
              <p className="text-muted-foreground">
                Posted {posted}.{' '}
                <a className="underline" href={STATUS_PAGE_URL} target="_blank" rel="noreferrer">
                  Status page
                </a>
              </p>
            </div>
          )}
        </div>
      </div>
      {!inPage && <div className="h-[var(--incident-notice-height,0px)]" />}
    </>
  );
}
