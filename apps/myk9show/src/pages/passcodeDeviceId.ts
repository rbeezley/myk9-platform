const STORAGE_KEY = 'myk9.passcodeDeviceId';

/**
 * A random id kept on this device so its own wrong tries do not count against other phones on the
 * same network (MYK9-3439). Undefined when storage is unavailable; the network limit still applies.
 */
export function getPasscodeDeviceId(): string | undefined {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored) return stored;
    const created = crypto.randomUUID();
    window.localStorage.setItem(STORAGE_KEY, created);
    return created;
  } catch {
    return undefined;
  }
}
