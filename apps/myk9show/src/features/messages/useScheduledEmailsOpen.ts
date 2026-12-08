import { useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';

/**
 * Whether the scheduled-email settings panel is open. The deep links (`?section=scheduled`,
 * and the `#scheduled-emails` recovery link) open it; the secretary's own open and close wins
 * until a deep link arrives again. Closing drops `?section=scheduled` and the hash, and keeps the secretary on Email delivery, so a
 * refresh stays closed and the same link opens it again.
 */
export function useScheduledEmailsOpen(): [boolean, (open: boolean) => void] {
  const [searchParams] = useSearchParams();
  const { pathname, hash } = useLocation();
  const navigate = useNavigate();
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
    if (!open && deepLink) {
      const next = new URLSearchParams(searchParams);
      next.delete('section');
      next.set('view', 'email');
      navigate({ pathname, search: `?${next.toString()}`, hash: '' }, { replace: true });
    }
  }

  return [manual ?? deepLink, setOpen];
}
