import { useCallback, useRef } from 'react';

/** The scroll area's own p-2 (16px) and 1px borders. */
const SCROLL_AREA_CHROME_PX = 18;

/** The preview sheet is US Letter wide: 8.5in at 96 CSS pixels per inch. */
export const REPORT_SHEET_WIDTH_PX = 816;

/**
 * The zoom that makes the sheet fit `containerWidth`, never above 1 (a wide screen shows it at
 * full size). A phone shows the whole sheet, and pinch zoom reads it; sideways scrolling cut off
 * the right-hand columns (MYK9-3067).
 */
export function fitPreviewScale(containerWidth: number): number {
  if (!Number.isFinite(containerWidth) || containerWidth <= 0) return 1;
  return Math.min(1, containerWidth / REPORT_SHEET_WIDTH_PX);
}

/** Marks the sheet wrapper inside the scroll area; `usePreviewFit` zooms it. */
export const PREVIEW_SHEET_ATTR = 'data-report-preview-sheet';

/**
 * A callback ref for the preview scroll area. It zooms the sheet inside it to fit, straight on
 * the DOM and never through React state: a re-render of the preview would re-write the report
 * into its iframe, and the sheet must not flicker while it is read or printed.
 */
export function usePreviewFit(): (el: HTMLDivElement | null) => void {
  const observerRef = useRef<ResizeObserver | null>(null);

  return useCallback((el: HTMLDivElement | null) => {
    observerRef.current?.disconnect();
    observerRef.current = null;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const apply = () => {
      const sheet = el.querySelector<HTMLElement>(`[${PREVIEW_SHEET_ATTR}]`);
      if (sheet) sheet.style.zoom = String(fitPreviewScale(el.clientWidth - SCROLL_AREA_CHROME_PX));
    };
    apply();
    observerRef.current = new ResizeObserver(apply);
    observerRef.current.observe(el);
  }, []);
}
