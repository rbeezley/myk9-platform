import { useEffect, useState } from 'react';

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

/**
 * Tracks the width of `el` and returns the zoom that fits the sheet inside it. Takes the element
 * itself (from a callback ref), because the preview area is not rendered on every pass.
 */
export function useFitPreviewScale(el: HTMLElement | null, padding: number): number {
  const [scale, setScale] = useState(1);

  useEffect(() => {
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => setScale(fitPreviewScale(el.clientWidth - padding));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [el, padding]);

  return scale;
}

/** A callback ref for the preview scroll area, and the zoom that fits the sheet inside it. */
export function usePreviewFit(): [(el: HTMLDivElement | null) => void, number] {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  return [setEl, useFitPreviewScale(el, SCROLL_AREA_CHROME_PX)];
}
