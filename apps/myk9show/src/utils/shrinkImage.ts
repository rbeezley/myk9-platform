/**
 * Shrink a chosen photo in the browser before it is uploaded or saved (MYK9-3460).
 *
 * Phone photos arrive at several MB and were stored and shown at full size. Every
 * failure path hands back the original file: a big photo beats a lost one.
 */

/** Longest edge, in pixels. Covers also print on the premium's first page. */
const MAX_EDGE = { cover: 1600, dog: 1200, person: 800, logo: 600 } as const;

export type ImageKind = keyof typeof MAX_EDGE;

const TARGET_BYTES = 400 * 1024;
/** The storage bucket's limit. */
const MAX_BYTES = 5 * 1024 * 1024;
const JPEG_QUALITIES = [0.82, 0.72, 0.62];

function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise(resolve => canvas.toBlob(resolve, type, quality));
}

function hasTransparency(ctx: CanvasRenderingContext2D, width: number, height: number): boolean {
  const { data } = ctx.getImageData(0, 0, width, height);
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] !== 255) return true;
  }
  return false;
}

/** JPEG, or PNG when the picture has see-through pixels (club logos). The premium PDF draws both. */
async function encode(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  sourceType: string
): Promise<Blob | null> {
  if (sourceType !== 'image/jpeg' && hasTransparency(ctx, canvas.width, canvas.height)) {
    return toBlob(canvas, 'image/png');
  }
  let blob: Blob | null = null;
  for (const quality of JPEG_QUALITIES) {
    blob = await toBlob(canvas, 'image/jpeg', quality);
    if (!blob || blob.size <= TARGET_BYTES) break;
  }
  return blob;
}

export async function shrinkImageFile(file: File, kind: ImageKind): Promise<File> {
  // GIFs may be animated, which a canvas would flatten to one frame.
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return file;
  if (typeof createImageBitmap !== 'function') return file;

  try {
    // 'from-image' applies the phone's rotation tag, which re-encoding drops.
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, MAX_EDGE[kind] / Math.max(bitmap.width, bitmap.height));
    // The premium PDF cannot draw WebP, so covers and logos are converted even when small.
    const mustConvert = file.type === 'image/webp' && (kind === 'cover' || kind === 'logo');
    if (!mustConvert && scale === 1 && file.size <= TARGET_BYTES) {
      bitmap.close();
      return file;
    }

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return file;
    }
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();

    const blob = await encode(canvas, ctx, file.type);
    // A see-through picture re-encoded as PNG can come out bigger than it went in.
    if (!blob || blob.size >= (mustConvert ? MAX_BYTES : file.size)) return file;

    const stem = file.name.replace(/\.[^.]*$/, '') || 'photo';
    const extension = blob.type === 'image/png' ? 'png' : 'jpg';
    return new File([blob], `${stem}.${extension}`, { type: blob.type });
  } catch {
    return file;
  }
}
