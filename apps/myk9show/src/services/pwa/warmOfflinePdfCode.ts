import { useEffect } from 'react';
import { ON_DEMAND_WARM_REQUEST } from '@/swOnDemandChunks';
import { UserRole } from '@/types/auth-types';

/**
 * Roles whose devices must be able to print with no signal (MYK9-2585): the secretary's Show Desk
 * and Reports, the judge's packets and records, and the site admin. Everyone else keeps the PDF
 * code out of their first download.
 */
const PRINT_ROLES: readonly string[] = [UserRole.SECRETARY, UserRole.JUDGE, UserRole.SITE_ADMIN];

/** Wait for the app to settle before using the connection. */
const WARM_DELAY_MS = 4000;

export function hasPrintRole(roles: readonly string[]): boolean {
  return roles.some(role => PRINT_ROLES.includes(role));
}

type WarmTarget = {
  ready: Promise<{ active: { postMessage: (message: unknown) => void } | null }>;
};

/**
 * Ask the service worker to download the PDF libraries now. A device with no signal, or one that
 * asked the browser to save data, is left alone; the request is made again on the next app start.
 */
export async function requestPdfCodeWarmUp(
  container: WarmTarget | undefined,
  online: boolean,
  saveData: boolean
): Promise<boolean> {
  if (!container || !online || saveData) return false;
  const registration = await container.ready;
  if (!registration.active) return false;
  registration.active.postMessage({ type: ON_DEMAND_WARM_REQUEST });
  return true;
}

/** Warm the PDF code for a signed-in person with a print role, once the app has settled. */
export function useWarmOfflinePdfCode(roles: readonly string[]): void {
  const enabled = hasPrintRole(roles);
  useEffect(() => {
    if (!enabled || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } })
      .connection;
    const run = () =>
      void requestPdfCodeWarmUp(
        navigator.serviceWorker as unknown as WarmTarget,
        navigator.onLine,
        connection?.saveData === true
      ).catch(() => undefined);
    const timer = window.setTimeout(run, WARM_DELAY_MS);
    // A device that was offline at start asks again when the signal returns.
    window.addEventListener('online', run);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('online', run);
    };
  }, [enabled]);
}
