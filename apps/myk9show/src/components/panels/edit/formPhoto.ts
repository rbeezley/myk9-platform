import { withTimeout } from '@myk9/core';
import { notifications } from '@/lib/notifications';
import { logger } from '@/services/LoggingService';
import type { UploadResult } from '@/services/imageUploadService';
import { deviceIsOffline } from './panelSaveErrors';

/**
 * A photo chosen in an edit panel but not yet uploaded (MYK9-3519). `previewUrl` is only
 * for showing it in the panel: it is a `data:` URL and must never be written to a row.
 */
export interface PendingPhoto {
  file: File;
  previewUrl: string;
}

/** An upload on weak venue wifi must not hold the rest of the save for ever. */
const UPLOAD_TIMEOUT_MS = 30_000;

async function uploadOrNull(upload: () => Promise<UploadResult>): Promise<string | null> {
  if (deviceIsOffline()) return null;
  try {
    const result = await withTimeout(upload(), UPLOAD_TIMEOUT_MS, 'Photo upload');
    return result.success && result.url ? result.url : null;
  } catch (error) {
    logger.error('Photo upload failed', 'image-upload', undefined, error as Error);
    return null;
  }
}

export interface PhotoChange {
  /** What to write to the photo column; `undefined` leaves the stored photo alone. */
  url: string | undefined;
  /** A chosen photo could not be uploaded; the rest of the form should still save. */
  failed: boolean;
}

interface ResolvePhotoArgs {
  pending: PendingPhoto | null | undefined;
  /** The photo address the form holds now, and the one it opened with. */
  current?: string | undefined;
  initial?: string | undefined;
  upload: (file: File) => Promise<UploadResult>;
}

export async function resolvePhotoChange({
  pending,
  current,
  initial,
  upload,
}: ResolvePhotoArgs): Promise<PhotoChange> {
  if (pending) {
    const url = await uploadOrNull(() => upload(pending.file));
    return { url: url ?? undefined, failed: url === null };
  }
  // Unchanged, or a picture stored as text before uploads: never write it back.
  const changed = (current ?? '') !== (initial ?? '') && !current?.startsWith('data:');
  return { url: changed ? (current ?? '') : undefined, failed: false };
}

export function warnPhotoNotSaved(page: 'dog' | 'person'): void {
  notifications.warning(
    `Saved without the photo, which could not be uploaded. Add it later from the ${page}'s page.`
  );
}
