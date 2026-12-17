import type { DraftMetadata } from '@/hooks/draftMetadata';
import { DRAFT_STORAGE_KEY_PREFIX, draftKey } from '@/hooks/draftStorageKeys';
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
      const list: DraftMetadata[] = JSON.parse(localStorage.getItem(key) ?? '[]');
      for (const item of list) {
        if (item.userId !== userId || !item.showId) continue;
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
    return null;
  }
  return newest;
}
