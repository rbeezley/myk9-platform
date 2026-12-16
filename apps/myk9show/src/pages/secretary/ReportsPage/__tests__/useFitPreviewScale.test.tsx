import { describe, expect, it, vi, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { REPORT_SHEET_WIDTH_PX, fitPreviewScale, useFitPreviewScale } from '../useFitPreviewScale';

describe('fitPreviewScale', () => {
  it('shows the sheet at full size when it fits', () => {
    expect(fitPreviewScale(1200)).toBe(1);
    expect(fitPreviewScale(REPORT_SHEET_WIDTH_PX)).toBe(1);
  });

  it('shrinks the sheet to a 375px phone so no column is cut off', () => {
    const scale = fitPreviewScale(375 - 32 - 18);
    expect(scale).toBeLessThan(0.5);
    expect(REPORT_SHEET_WIDTH_PX * scale).toBeLessThanOrEqual(375 - 32 - 18);
  });

  it('falls back to full size for a width it cannot use', () => {
    expect(fitPreviewScale(0)).toBe(1);
    expect(fitPreviewScale(Number.NaN)).toBe(1);
  });
});

describe('useFitPreviewScale', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('follows the width of the element as it resizes', () => {
    let notify: () => void = () => {};
    class FakeObserver {
      constructor(cb: () => void) {
        notify = cb;
      }
      observe() {}
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', FakeObserver);
    const el = document.createElement('div');
    let width = 400;
    Object.defineProperty(el, 'clientWidth', { get: () => width });

    const { result } = renderHook(() => useFitPreviewScale(el, 18));
    expect(result.current).toBeCloseTo((400 - 18) / REPORT_SHEET_WIDTH_PX);

    width = 1000;
    act(() => notify());
    expect(result.current).toBe(1);
  });
});
