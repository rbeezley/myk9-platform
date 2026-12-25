import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolvePhotoChange } from './formPhoto';

const file = new File(['x'], 'dog.jpg', { type: 'image/jpeg' });
const pending = { file, previewUrl: 'data:image/jpeg;base64,eA==' };
const URL_OK = 'https://cdn.test/images/dogs/u/new/1-dog.jpg';
const uploaded = () => vi.fn().mockResolvedValue({ success: true, url: URL_OK });

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('resolvePhotoChange (MYK9-3519)', () => {
  it('uploads the chosen file and writes its address, never the preview', async () => {
    const upload = uploaded();
    const result = await resolvePhotoChange({ pending, current: '', initial: '', upload });
    expect(upload).toHaveBeenCalledWith(file);
    expect(result).toEqual({ url: URL_OK, failed: false });
  });

  it.each([
    ['the upload is refused', vi.fn().mockResolvedValue({ success: false, error: 'no' })],
    ['the upload throws', vi.fn().mockRejectedValue(new Error('network'))],
  ])('leaves the stored photo alone when %s', async (_name, upload) => {
    const result = await resolvePhotoChange({ pending, current: '', initial: 'x', upload });
    expect(result).toEqual({ url: undefined, failed: true });
  });

  it('does not try to upload offline', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const upload = uploaded();
    const result = await resolvePhotoChange({ pending, current: '', initial: '', upload });
    expect(upload).not.toHaveBeenCalled();
    expect(result.failed).toBe(true);
  });

  it('gives up on an upload that never answers', async () => {
    vi.useFakeTimers();
    const upload = vi.fn().mockReturnValue(new Promise(() => {}));
    const result = resolvePhotoChange({ pending, current: '', initial: '', upload });
    await vi.advanceTimersByTimeAsync(30_000);
    await expect(result).resolves.toEqual({ url: undefined, failed: true });
  });

  it.each([
    ['an untouched address', 'https://a.test/1.jpg', 'https://a.test/1.jpg', undefined],
    [
      'an untouched photo stored as text',
      'data:image/png;base64,a',
      'data:image/png;base64,a',
      undefined,
    ],
    ['a text value that differs', 'data:image/png;base64,b', '', undefined],
    ['a removed photo', '', 'https://a.test/1.jpg', ''],
  ])('writes the right value for %s', async (_name, current, initial, url) => {
    const result = await resolvePhotoChange({
      pending: null,
      current,
      initial,
      upload: uploaded(),
    });
    expect(result).toEqual({ url, failed: false });
  });
});
