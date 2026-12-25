import { useCallback, useEffect, useRef, useState } from 'react';
import { notifications } from '@/lib/notifications';
import { ALLOWED_IMAGE_TYPES, MAX_FILE_SIZE } from '@/services/imageUploadService';
import { shrinkImageFile, type ImageKind } from '@/utils/shrinkImage';
import type { PendingPhoto } from '@/components/panels/edit/formPhoto';

const ALLOWED_TYPES: readonly string[] = ALLOWED_IMAGE_TYPES;

/**
 * Shrink a chosen photo and hand back its preview data URL and the shrunk file.
 *
 * Shrinking takes a moment, so only the newest pick may land: an earlier one, or one
 * still running when the dialog closes, is dropped. The old preview is cleared at once
 * so Save cannot store a picture the user has already replaced.
 */
export function usePhotoPick(
  kind: ImageKind,
  isOpen: boolean,
  setPreview: (dataUrl: string | null, file?: File) => void
) {
  const latest = useRef(0);

  useEffect(() => {
    if (!isOpen) latest.current += 1;
  }, [isOpen]);

  return useCallback(
    (file: File) => {
      // A dropped file skips the input's `accept`.
      if (!ALLOWED_TYPES.includes(file.type)) {
        notifications.error('Please choose a JPEG, PNG, WebP, or GIF image.');
        return;
      }
      const pick = ++latest.current;
      setPreview(null);
      void shrinkImageFile(file, kind).then(photo => {
        if (pick !== latest.current) return;
        // Checked after shrinking, so a large phone photo still goes through.
        if (photo.size > MAX_FILE_SIZE) {
          notifications.error('That picture is too large. Maximum size is 5MB.');
          return;
        }
        const reader = new FileReader();
        reader.onload = ev => {
          if (pick === latest.current) setPreview(ev.target?.result as string, photo);
        };
        reader.readAsDataURL(photo);
      });
    },
    [kind, setPreview]
  );
}

/** `usePhotoPick` for a panel that uploads on save: keeps the file with its preview. */
export function usePendingPhotoPick(kind: ImageKind, isOpen: boolean) {
  const [pick, setPick] = useState<PendingPhoto | null>(null);
  const showPick = useCallback((previewUrl: string | null, file?: File) => {
    setPick(previewUrl && file ? { file, previewUrl } : null);
  }, []);
  const handleFileUpload = usePhotoPick(kind, isOpen, showPick);
  const clearPick = useCallback(() => setPick(null), []);
  return { pick, clearPick, handleFileUpload };
}
