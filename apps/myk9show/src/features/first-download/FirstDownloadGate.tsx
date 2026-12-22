import { lazy, Suspense, useCallback, useEffect, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import {
  expediteFirstDownload,
  hasSavedData,
  isFirstDownload,
  markSavedData,
} from './firstDownload';

// Loaded only on a first download, so no one else carries it in the app's start-up code.
const FirstDownloadScreen = lazy(() =>
  import('./FirstDownloadScreen').then(m => ({ default: m.FirstDownloadScreen }))
);

/**
 * The signed-in surfaces that read show data. Sign-in, account and legal pages are never covered,
 * nor is `/at-show` itself: it holds the passcode form, which signs in before the code is checked.
 */
const COVERED_PATH = /^\/(secretary|judge|exhibitor|shows|dogs)(\/|$)|^\/at-show\/.|^\/$/;

/**
 * MYK9-3354: on a device's first download, hold the page (and so its own reads) behind one
 * loading screen. A device with saved data, or no connection, renders its page immediately.
 * Once a signed-in page has rendered, the screen never covers it, so nothing on it is lost.
 */
export function FirstDownloadGate({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const { user } = useAuthContext();
  const { isOnline } = useNetworkStatus();
  const [phase, setPhase] = useState<'checking' | 'show' | 'open'>('checking');

  const covered = phase !== 'open' && !!user && COVERED_PATH.test(pathname);
  // Saved data or no signal: this page renders now and stays, even if either changes later.
  // While the screen is up it saves its own marker, so only lost signal closes it early.
  if (covered && (!isOnline || (phase === 'checking' && hasSavedData()))) setPhase('open');
  const eligible = covered && isOnline && (phase === 'show' || !hasSavedData());

  useEffect(() => {
    if (!eligible || phase !== 'checking') return undefined;
    let cancelled = false;
    void isFirstDownload().then(first => {
      if (cancelled) return;
      if (!first) markSavedData();
      setPhase(first ? 'show' : 'open');
    });
    return () => {
      cancelled = true;
    };
  }, [eligible, phase]);

  const open = useCallback(() => {
    expediteFirstDownload();
    setPhase('open');
  }, []);

  if (!eligible) return <>{children}</>;
  if (phase !== 'show') return null;
  return (
    <Suspense fallback={null}>
      <FirstDownloadScreen onOpen={open} />
    </Suspense>
  );
}
