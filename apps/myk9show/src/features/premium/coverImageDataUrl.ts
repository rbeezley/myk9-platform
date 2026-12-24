import type { PremiumStyle } from '@/types/premium-types';
import { shrinkImageFile } from '@/utils/shrinkImage';
export async function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
        return;
      }
      reject(new Error('We could not read that image. Please try another file.'));
    };
    reader.onerror = () =>
      reject(new Error('We could not read that image. Please try another file.'));
    reader.readAsDataURL(file);
  });
}

/** A chosen cover as the upload will store it, for the PDF preview. */
export async function coverFileToDataUrl(file: File): Promise<string> {
  return fileToDataUrl(await shrinkImageFile(file, 'cover'));
}

/** The PDF decodes PNG and JPEG only; a WebP photo would leave the cover without it. */
export function pdfCanDraw(dataUrl: string): boolean {
  return /^data:image\/(png|jpe?g);/i.test(dataUrl);
}

export async function resolvePdfCoverImageSrc(url: string | null): Promise<string | null> {
  if (!url) return null;
  if (url.startsWith('data:')) return url;

  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const blob = await response.blob();
    return await fileToDataUrl(new File([blob], 'premium-cover', { type: blob.type }));
  } catch {
    return null;
  }
}

/** The styles whose PDF cover draws the club's photo. */
export const PHOTO_COVER_STYLES: readonly PremiumStyle[] = ['poster', 'magazine', 'gazette'];
