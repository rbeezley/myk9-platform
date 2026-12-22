import { useEffect, type ComponentProps, type RefObject } from 'react';
import { firstEntry } from '@/components/panels/usePanelModeFocus';
import { Button } from '@/components/ui/button';
import { RESTART_THE_APP_LABEL } from '@/lib/offlineCopy';
import { SuspenseWrapper } from '@/routes/utils/SuspenseWrapper';
import { createResettableLazy, importWithRetry } from '@/utils/lazyWithRetry';
import type { MessageCenterComposeForm } from './MessageCenterComposeForm';

// Loaded when someone composes: the Message Center sits in the app shell, and the form
// need not. A failure stays inside the panel and never reloads the page under it.
const ComposeForm = createResettableLazy<typeof MessageCenterComposeForm>(
  () =>
    importWithRetry(() =>
      import('./MessageCenterComposeForm').then(m => ({ default: m.MessageCenterComposeForm }))
    ),
  { autoReload: false }
);

/**
 * The panel focused its empty body while the form loaded; move on to the first field.
 * After Try Again the focused button is gone, so focus has dropped to the document.
 */
function FocusOnArrival({ bodyRef }: { bodyRef: RefObject<HTMLDivElement | null> }) {
  useEffect(() => {
    const body = bodyRef.current;
    const active = document.activeElement;
    if (body && (active === body || active === document.body)) firstEntry(body)?.focus();
  }, [bodyRef]);
  return null;
}

export function LazyComposeForm({
  bodyRef,
  ...props
}: ComponentProps<typeof MessageCenterComposeForm> & {
  bodyRef: RefObject<HTMLDivElement | null>;
}) {
  return (
    <SuspenseWrapper
      fallback={
        <p data-testid="compose-loading" className="p-3 text-sm text-muted-foreground">
          Loading
        </p>
      }
      errorFallback={(_, retry) => (
        <div role="alert" className="space-y-3 p-3 text-sm">
          <p>The message form did not load. Try again, or restart the app.</p>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={retry}>
              Try Again
            </Button>
            <Button variant="outline" size="sm" onClick={() => window.location.reload()}>
              {RESTART_THE_APP_LABEL}
            </Button>
          </div>
        </div>
      )}
    >
      <ComposeForm {...props} />
      <FocusOnArrival bodyRef={bodyRef} />
    </SuspenseWrapper>
  );
}
