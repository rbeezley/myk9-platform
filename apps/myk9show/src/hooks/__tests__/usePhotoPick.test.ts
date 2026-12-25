import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { usePhotoPick } from '../usePhotoPick';
import { shrinkImageFile } from '@/utils/shrinkImage';

vi.mock('@/utils/shrinkImage', () => ({ shrinkImageFile: vi.fn() }));

const photo = (text: string) => new File([text], `${text}.jpg`, { type: 'image/jpeg' });

/** Each pick's shrink finishes only when the test says so. */
function deferShrinks() {
  const finish: Array<() => void> = [];
  vi.mocked(shrinkImageFile).mockImplementation(
    file => new Promise(resolve => finish.push(() => resolve(file)))
  );
  return finish;
}

const settle = () => act(() => new Promise<void>(resolve => setTimeout(resolve, 20)));

describe('usePhotoPick', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('keeps the newest pick when an older one finishes last', async () => {
    const finish = deferShrinks();
    const setPreview = vi.fn();
    const { result } = renderHook(() => usePhotoPick('dog', true, setPreview));

    act(() => {
      result.current(photo('big'));
      result.current(photo('small'));
    });
    act(() => finish[1]!());
    await waitFor(() =>
      expect(setPreview).toHaveBeenLastCalledWith(
        `data:image/jpeg;base64,${btoa('small')}`,
        expect.any(File)
      )
    );
    act(() => finish[0]!());
    await settle();

    expect(setPreview).toHaveBeenLastCalledWith(
      `data:image/jpeg;base64,${btoa('small')}`,
      expect.any(File)
    );
    expect(shrinkImageFile).toHaveBeenCalledWith(expect.any(File), 'dog');
  });

  it('refuses a dropped file that is not a picture', async () => {
    const setPreview = vi.fn();
    const { result } = renderHook(() => usePhotoPick('person', true, setPreview));

    act(() => result.current(new File(['%PDF'], 'entry.pdf', { type: 'application/pdf' })));
    await settle();

    expect(setPreview).not.toHaveBeenCalled();
    expect(shrinkImageFile).not.toHaveBeenCalled();
  });

  it('drops a pick that finishes after the dialog closed', async () => {
    const finish = deferShrinks();
    const setPreview = vi.fn();
    const { result, rerender } = renderHook(({ open }) => usePhotoPick('logo', open, setPreview), {
      initialProps: { open: true },
    });

    act(() => result.current(photo('late')));
    rerender({ open: false });
    act(() => finish[0]!());
    await settle();

    // Only the clear made at pick time.
    expect(setPreview.mock.calls).toEqual([[null]]);
  });
});
