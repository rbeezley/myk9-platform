/** Every upload sends the shrunk photo, not the one the camera made (MYK9-3460). */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { uploadDogPhoto, uploadProfilePhoto, uploadShowCover } from '../imageUploadService';

const { mockUpload, mockShrink, small } = vi.hoisted(() => ({
  mockUpload: vi.fn(),
  mockShrink: vi.fn(),
  small: new File(['s'], 'IMG_1.jpg', { type: 'image/jpeg' }),
}));

vi.mock('@/utils/shrinkImage', () => ({ shrinkImageFile: mockShrink }));
vi.mock('../database/supabaseClient', () => ({
  supabase: {
    auth: { getSession: vi.fn().mockResolvedValue({ data: { session: { user: { id: 'u1' } } } }) },
    storage: {
      from: () => ({
        upload: mockUpload,
        getPublicUrl: () => ({ data: { publicUrl: 'https://x/y' } }),
      }),
    },
  },
}));

const original = new File(['o'], 'IMG_1.png', { type: 'image/png' });

describe('uploads send the shrunk photo', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpload.mockResolvedValue({ error: null });
    mockShrink.mockResolvedValue(small);
  });

  it.each([
    ['profile', () => uploadProfilePhoto(original), 'person', /^profiles\/u1\/\d+-IMG_1\.jpg$/],
    ['dog', () => uploadDogPhoto('d1', original), 'dog', /^dogs\/u1\/d1\/\d+-IMG_1\.jpg$/],
    ['show cover', () => uploadShowCover('s1', original), 'cover', /^shows\/s1\/cover\.webp$/],
  ])('%s', async (_label, upload, kind, path) => {
    await upload();

    expect(mockShrink).toHaveBeenCalledWith(original, kind);
    expect(mockUpload).toHaveBeenCalledWith(expect.stringMatching(path), small, expect.anything());
  });
});
