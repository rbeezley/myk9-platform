import type { DraftMetadata } from '@/hooks/draftMetadata';
import { DRAFT_STORAGE_KEY_PREFIX, draftKey, draftMetadataKey } from '@/hooks/draftStorageKeys';
import { clearWizardSession } from '@/hooks/wizardDraftSession';
import { readSavedDraftMetadata } from '@/hooks/readSavedDraftMetadata';

/**
 * MYK9-3176: the wizard saves a started entry as a draft on this device, but the
 * cart page only knew about filed cart lines. An exhibitor who left the wizard saw
 * "Nothing in your entry yet" and thought the work was lost. This finds the newest
 * draft that still has dogs picked and was not submitted, across every show.
 */
export function findResumableEntryDraft(userId: string): DraftMetadata | null {
  if (!userId || typeof localStorage === 'undefined') return null;
  const metadataPrefix = `${DRAFT_STORAGE_KEY_PREFIX}-metadata-`;
  const suffix = `-${userId}`;
  let newest: DraftMetadata | null = null;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith(metadataPrefix) || !key.endsWith(suffix)) continue;
      const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
      if (!Array.isArray(parsed)) continue;
      for (const item of parsed as DraftMetadata[]) {
        if (!item || item.userId !== userId || !item.showId) continue;
        const checked = readSavedDraftMetadata(
          item,
          draftKey(DRAFT_STORAGE_KEY_PREFIX, item.showId, userId, item.id),
          item.showId,
          userId
        );
        if ((checked.selectedDogsCount ?? 0) === 0 || checked.completed) continue;
        if (!newest || checked.timestamp > newest.timestamp) newest = checked;
      }
    }
  } catch {
    return newest;
  }
  return newest;
}

/**
 * Discards the show's whole saved entry for this exhibitor: every draft the wizard kept
 * (it keeps several per show) and the open-session marker, so reopening the wizard cannot
 * bring an older draft back. Mirrors "Start over" on the wizard's own resume prompt.
 */
export function discardEntryDraft(draft: DraftMetadata): void {
  try {
    const metaKey = draftMetadataKey(DRAFT_STORAGE_KEY_PREFIX, draft.showId, draft.userId);
    const parsed: unknown = JSON.parse(localStorage.getItem(metaKey) ?? '[]');
    const list = Array.isArray(parsed) ? (parsed as DraftMetadata[]) : [];
    for (const item of [draft, ...list]) {
      if (!item?.id) continue;
      localStorage.removeItem(
        draftKey(DRAFT_STORAGE_KEY_PREFIX, draft.showId, draft.userId, item.id)
      );
    }
    localStorage.removeItem(metaKey);
  } catch {
    // Storage unavailable: nothing was saved to discard.
  }
  clearWizardSession(draft.showId, draft.userId);
}
