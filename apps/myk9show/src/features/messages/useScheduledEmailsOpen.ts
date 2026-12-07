import { useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';

/**
 * Whether the scheduled-email settings panel is open. The deep links (`?section=scheduled`,
 * and the `#scheduled-emails` recovery link) open it; the secretary's own open and close wins
 * until a deep link arrives again. Closing drops `?section=scheduled`, so a refresh stays closed.
 */
export function useScheduledEmailsOpen(): [boolean, (open: boolean) => void] {
  const [searchParams, setSearchParams] = useSearchParams();
  const { hash } = useLocation();
  const deepLink = searchParams.get('section') === 'scheduled' || hash === '#scheduled-emails';
  const [manual, setManual] = useState<boolean | null>(null);
  const [sawDeepLink, setSawDeepLink] = useState(deepLink);

  // A deep link that arrives after the secretary closed the panel opens it again.
  if (deepLink !== sawDeepLink) {
    setSawDeepLink(deepLink);
    if (deepLink) setManual(null);
  }

  function setOpen(open: boolean) {
    setManual(open);
    if (!open && searchParams.get('section') === 'scheduled') {
      setSearchParams(
        prev => {
          const next = new URLSearchParams(prev);
          next.delete('section');
          return next;
        },
        { replace: true }
      );
    }
  }

  return [manual ?? deepLink, setOpen];
}
