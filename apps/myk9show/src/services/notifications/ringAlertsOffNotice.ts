/**
 * MYK9-3817: signing out stops ring alerts on this device, so the person is told.
 * One record says who still has to say it. It holds no account or name.
 *
 * - `tell`: they signed out; say it on the page they land on.
 * - `told`: the sign-out warning already said it.
 * - `ended`: the sign-in expired or was ended for them; the sign-in page says it.
 */
export type RingAlertsOff = 'tell' | 'told' | 'ended';

const RING_ALERTS_OFF_STORAGE_KEY = 'myk9-ring-alerts-off';

export const RING_ALERTS_STOPPED_TOAST_ID = 'ring-alerts-stopped';

const listeners = new Set<() => void>();

export function readRingAlertsOff(): RingAlertsOff | null {
  try {
    const value = window.localStorage.getItem(RING_ALERTS_OFF_STORAGE_KEY);
    return value === 'tell' || value === 'told' || value === 'ended' ? value : null;
  } catch {
    return null;
  }
}

function write(value: RingAlertsOff | null): void {
  try {
    if (value) window.localStorage.setItem(RING_ALERTS_OFF_STORAGE_KEY, value);
    else window.localStorage.removeItem(RING_ALERTS_OFF_STORAGE_KEY);
  } catch (error) {
    // Full storage must not stop a sign-out.
    console.error('Could not save the ring alerts notice:', error);
  }
  listeners.forEach(listener => listener());
}

/** The sign-out warning showed the line. */
export const markRingAlertsTold = (): void => write('told');

/** The person is signing out with alerts on. */
export function noteRingAlertsSignOut(): void {
  if (readRingAlertsOff() !== 'told') write('tell');
}

/** Alerts were turned off; a sign-out the person chose has already recorded itself. */
export function noteRingAlertsEnded(): void {
  if (!readRingAlertsOff()) write('ended');
}

export const clearRingAlertsOff = (): void => write(null);

export function subscribeRingAlertsOff(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

/** "phone" on a phone, "device" on a tablet or computer. */
export function thisDeviceNoun(): 'phone' | 'device' {
  return /iPhone|Android.+Mobile/i.test(window.navigator.userAgent ?? '') ? 'phone' : 'device';
}

export function ringAlertsWillStopText(): string {
  return `Ring alerts will stop on this ${thisDeviceNoun()} until you sign in again.`;
}

export function ringAlertsAreOffText(): string {
  return `You were signed out. Ring alerts are off on this ${thisDeviceNoun()} until you sign in again.`;
}
