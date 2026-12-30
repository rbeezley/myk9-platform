/**
 * Recognising an exhausted storage quota.
 *
 * A full disk aborts the IndexedDB write and the failure reaches the caller.
 * Nothing is deleted to make room: a saved row cannot be fetched again offline,
 * and two reviews found ways an automatic clear-out lost or stranded show
 * data (MYK9-3766).
 */

/**
 * Detect a storage-quota-exhausted error across browser quirks.
 *
 * - Chromium/standard: `DOMException` with `name === 'QuotaExceededError'`.
 * - `idb` aborted transaction: `name === 'AbortError'` with the quota error in
 *   the message ("QuotaExceededError").
 * - Legacy Firefox numeric codes: `1014` (NS_ERROR_DOM_QUOTA_REACHED) and the
 *   generic `22` (QUOTA_EXCEEDED_ERR).
 */
export function isQuotaExceededError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; message?: string; code?: number };
  const name = e.name ?? '';
  const message = e.message ?? '';

  if (name === 'QuotaExceededError') return true;
  if (e.code === 22 || e.code === 1014) return true;
  // idb reports a quota-aborted transaction as AbortError carrying the
  // original quota error in its message.
  if (name === 'AbortError' && /quota/i.test(message)) return true;

  return false;
}
