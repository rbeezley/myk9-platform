/**
 * Armband helpers. An entry with no armband carries `null`; it is never turned
 * into the number 0 (a "0" badge reads as a real competitor number).
 */

/** What to show where an armband belongs and the entry has none. */
export const NO_ARMBAND_LABEL = '—';

/** Display text for an armband: the number, or "—" when there is none. */
export function formatArmband(armband: number | string | null | undefined): string {
  return armband == null || armband === '' ? NO_ARMBAND_LABEL : String(armband);
}

/**
 * The armband as issued (`12`, `12A`), or null when the entry has none. Prefer
 * this over the numeric `armband` wherever the number is shown or handed on:
 * a suffixed armband has no number (MYK9-2800).
 */
export function issuedArmband(entry: {
  armband: number | null;
  armbandLabel?: string | null | undefined;
}): string | null {
  if (entry.armbandLabel) return entry.armbandLabel;
  return entry.armband != null ? String(entry.armband) : null;
}
