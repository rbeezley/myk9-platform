import { useEffect } from 'react';
import { resolvePdfCoverImageSrc } from './coverImageDataUrl';

/** Loads the cover as a data URL, which is what the PDF can embed. */
export function useResolvedPdfCover({
  coverImageUrl,
  src,
  remoteUrl,
  setSrc,
  setRemoteUrl,
  setFailed,
}: {
  coverImageUrl: string | null;
  src: string | null;
  remoteUrl: string | null;
  setSrc: (src: string | null) => void;
  setRemoteUrl: (url: string | null) => void;
  setFailed: (failed: boolean) => void;
}) {
  useEffect(() => {
    let cancelled = false;
    if (!coverImageUrl) {
      setSrc(null);
      setRemoteUrl(null);
      setFailed(false);
      return;
    }
    if (coverImageUrl === remoteUrl && src?.startsWith('data:')) {
      setFailed(false);
      return;
    }
    setFailed(false);
    void resolvePdfCoverImageSrc(coverImageUrl).then(resolved => {
      if (cancelled) return;
      setSrc(resolved);
      setRemoteUrl(resolved ? coverImageUrl : null);
      setFailed(!resolved);
    });
    return () => {
      cancelled = true;
    };
  }, [remoteUrl, src, coverImageUrl, setSrc, setRemoteUrl, setFailed]);
}
