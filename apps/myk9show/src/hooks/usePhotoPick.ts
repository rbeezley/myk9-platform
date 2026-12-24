import { useCallback, useEffect, useRef } from 'react';
import { shrinkImageFile, type ImageKind } from '@/utils/shrinkImage';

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
      const pick = ++latest.current;
      setPreview(null);
      void shrinkImageFile(file, kind).then(photo => {
        if (pick !== latest.current) return;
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
