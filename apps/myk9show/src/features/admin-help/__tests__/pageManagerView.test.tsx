import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useIsPageManagerView, usePublishPageManagerView } from '../pageManagerView';

describe('page manager view (MYK9-2396)', () => {
  it('is off until a page reports it, follows the page, and resets when the page leaves', () => {
    const viewer = renderHook(() => useIsPageManagerView());
    expect(viewer.result.current).toBe(false);

    const page = renderHook(({ manager }) => usePublishPageManagerView(manager), {
      initialProps: { manager: true },
    });
    expect(viewer.result.current).toBe(true);

    page.rerender({ manager: false });
    expect(viewer.result.current).toBe(false);

    page.rerender({ manager: true });
    page.unmount();
    expect(viewer.result.current).toBe(false);
  });
});
