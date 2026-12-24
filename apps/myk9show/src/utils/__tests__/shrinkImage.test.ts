import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { shrinkImageFile } from '../shrinkImage';

const fileOf = (name: string, type: string, size: number) => {
  const file = new File(['x'], name, { type });
  Object.defineProperty(file, 'size', { value: size });
  return file;
};

const drawImage = vi.fn();
const close = vi.fn();
let alpha = 255;
let encodedSizes: number[] = [];
const toBlob = vi.fn();

function stubBitmap(width: number, height: number) {
  const decode = vi.fn().mockResolvedValue({ width, height, close });
  vi.stubGlobal('createImageBitmap', decode);
  return decode;
}

describe('shrinkImageFile', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    alpha = 255;
    encodedSizes = [1000];
    toBlob.mockImplementation((done: (blob: Blob) => void, type: string) => {
      const blob = new Blob(['y'], { type });
      Object.defineProperty(blob, 'size', { value: encodedSizes.shift() ?? 1000 });
      done(blob);
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage,
      getImageData: () => ({ data: new Uint8ClampedArray([0, 0, 0, alpha]) }),
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(toBlob);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('scales a phone photo to the cover size as a JPEG, applying its rotation', async () => {
    const decode = stubBitmap(4000, 3000);
    const file = fileOf('IMG_1.jpeg', 'image/jpeg', 5 * 1024 * 1024);

    const result = await shrinkImageFile(file, 'cover');

    expect(decode).toHaveBeenCalledWith(file, { imageOrientation: 'from-image' });
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 1600, 1200);
    expect(result.name).toBe('IMG_1.jpg');
    expect(result.type).toBe('image/jpeg');
  });

  it('lowers the quality until the file is under the target', async () => {
    stubBitmap(4000, 3000);
    encodedSizes = [700 * 1024, 300 * 1024];

    const result = await shrinkImageFile(fileOf('a.jpg', 'image/jpeg', 3_000_000), 'dog');

    expect(toBlob).toHaveBeenCalledTimes(2);
    expect(result.size).toBeLessThanOrEqual(400 * 1024);
  });

  it('keeps a see-through logo as PNG', async () => {
    stubBitmap(2000, 2000);
    alpha = 0;

    const result = await shrinkImageFile(fileOf('logo.png', 'image/png', 900_000), 'logo');

    expect(result.type).toBe('image/png');
    expect(result.name).toBe('logo.png');
  });

  it('converts a small WebP logo, which the premium PDF cannot draw', async () => {
    stubBitmap(300, 300);

    const result = await shrinkImageFile(fileOf('mark.webp', 'image/webp', 500), 'logo');

    expect(result.type).toBe('image/jpeg');
  });

  it('leaves an already small photo alone', async () => {
    stubBitmap(500, 400);
    const file = fileOf('small.jpg', 'image/jpeg', 50_000);

    expect(await shrinkImageFile(file, 'person')).toBe(file);
    expect(drawImage).not.toHaveBeenCalled();
  });

  it('converts a GIF logo, which the premium PDF cannot draw', async () => {
    stubBitmap(300, 300);
    alpha = 0;

    const result = await shrinkImageFile(fileOf('mark.gif', 'image/gif', 500), 'logo');

    expect(result.type).toBe('image/png');
  });

  it('leaves dog and person GIFs alone', async () => {
    const decode = stubBitmap(4000, 4000);
    const file = fileOf('dance.gif', 'image/gif', 2_000_000);

    expect(await shrinkImageFile(file, 'dog')).toBe(file);
    expect(decode).not.toHaveBeenCalled();
  });

  it('hands back the original when the browser cannot decode it', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('bad file')));
    const file = fileOf('broken.jpg', 'image/jpeg', 2_000_000);

    expect(await shrinkImageFile(file, 'cover')).toBe(file);
  });
});

describe('shrinkImageFile when re-encoding does not help', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('keeps the original rather than a bigger PNG, even when it would scale down', async () => {
    stubBitmap(3000, 3000);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage,
      getImageData: () => ({ data: new Uint8ClampedArray([0, 0, 0, 0]) }),
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(done => {
      const blob = new Blob(['y'], { type: 'image/png' });
      Object.defineProperty(blob, 'size', { value: 2_000_000 });
      done(blob);
    });
    const file = fileOf('art.webp', 'image/webp', 500_000);

    expect(await shrinkImageFile(file, 'dog')).toBe(file);
  });
});
