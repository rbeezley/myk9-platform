import { useCallback, useEffect, useRef } from 'react';
import { notifications } from '@/lib/notifications';
import { ALLOWED_IMAGE_TYPES, MAX_FILE_SIZE } from '@/services/imageUploadService';
import { shrinkImageFile, type ImageKind } from '@/utils/shrinkImage';

const ALLOWED_TYPES: readonly string[] = ALLOWED_IMAGE_TYPES;

/**
 * Turn a chosen photo into the shrunk data URL a photo dialog previews and saves.
 *
 * Shrinking takes a moment, so only the newest pick may land: an earlier one, or one
 * still running when the dialog closes, is dropped. The old preview is cleared at once
 * so Save cannot store a picture the user has already replaced.
 */
export function usePhotoPick(
  kind: ImageKind,
  isOpen: boolean,
  setPreview: (dataUrl: string | null) => void
) {
  const latest = useRef(0);

  useEffect(() => {
    if (!isOpen) latest.current += 1;
  }, [isOpen]);

  return useCallback(
    (file: File) => {
      // A dropped file skips the input's `accept`, and this one is saved as it is read.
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
          if (pick === latest.current) setPreview(ev.target?.result as string);
        };
        reader.readAsDataURL(photo);
      });
    },
    [kind, setPreview]
  );
}
