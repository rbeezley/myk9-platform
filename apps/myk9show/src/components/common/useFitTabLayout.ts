import { useCallback, useLayoutEffect, useRef, useState } from 'react';

/**
 * How a `fit` tab strip lays out its tabs below `lg` (MYK9-3310 follow-up, owner 2026-12-21):
 * one row while every tab fits with room between them, else three equal columns, else two.
 * Decided from the space the strip has and the tabs' real widths at the user's text size, so
 * enlarged phone text never pushes a tab off screen and is never shrunk.
 */
export type FitTabLayout = 'row' | 'cols3' | 'cols2';

/** The least room kept between two neighbouring tabs in the single row (px). */
export const FIT_ROW_MIN_GAP_PX = 2;
/** The gap between grid cells (px); the strip's grid classes use the same 2px (`gap-0.5`). */
export const FIT_GRID_GAP_PX = 2;

/**
 * Pure choice from measured widths: each tab's narrowest width with whole words (min-content,
 * label, count and padding included) as it sits in the single row (`rowWidths`) and as a grid
 * cell (`cellWidths`); `available` is the strip's inner width.
 */
export function chooseFitTabLayout(
  rowWidths: readonly number[],
  cellWidths: readonly number[],
  available: number
): FitTabLayout {
  const n = rowWidths.length;
  if (n === 0 || available <= 0) return 'row';
  const sum = rowWidths.reduce((a, b) => a + b, 0);
  if (sum + FIT_ROW_MIN_GAP_PX * (n - 1) <= available) return 'row';
  const widest = Math.max(...cellWidths);
  if (n > 3 && 3 * widest + 2 * FIT_GRID_GAP_PX <= available) return 'cols3';
  return n > 2 ? 'cols2' : 'row';
}

/**
 * Measures an invisible copy of the tabs (rendered at min-content width) against the strip and
 * picks the layout before paint. Re-measures when the strip's width changes or the text size
 * changes (the copy's tabs resize with it), and when `contentKey` (what the tabs show) changes.
 * Returns refs for the strip and the copy.
 */
export function useFitTabLayout(enabled: boolean, contentKey: string) {
  const stripRef = useRef<HTMLDivElement | null>(null);
  const mirrorRef = useRef<HTMLDivElement | null>(null);
  const [layout, setLayout] = useState<FitTabLayout>('row');

  const measure = useCallback(() => {
    const strip = stripRef.current;
    const mirror = mirrorRef.current;
    if (!strip || !mirror) return;
    const [rowGroup, gridGroup] = Array.from(mirror.children);
    if (!rowGroup || !gridGroup) return;
    const widthsOf = (group: Element) =>
      Array.from(group.children, child => (child as HTMLElement).offsetWidth);
    setLayout(chooseFitTabLayout(widthsOf(rowGroup), widthsOf(gridGroup), strip.clientWidth));
  }, []);

  useLayoutEffect(() => {
    if (!enabled) return undefined;
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => measure());
    if (stripRef.current) observer.observe(stripRef.current);
    if (mirrorRef.current) {
      for (const group of Array.from(mirrorRef.current.children)) {
        for (const child of Array.from(group.children)) observer.observe(child);
      }
    }
    return () => observer.disconnect();
  }, [enabled, measure, contentKey]);

  return { stripRef, mirrorRef, layout: enabled ? layout : ('row' as FitTabLayout) };
}
