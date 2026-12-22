/**
 * MYK9-3367: a show or club name at the largest size that fits its column. It starts at `max`
 * and steps down until no word is wider than the column and the block is no taller than
 * `maxHeight`; a word still too wide at `min` breaks rather than being cut off.
 */
import { useLayoutEffect, useRef, type CSSProperties } from 'react';

interface FittedTextProps {
  as?: 'h1' | 'p';
  text: string;
  /** Font size in px at desktop width. */
  max: number;
  /** Font size in px at phone width (640 and under). */
  phoneMax: number;
  min?: number;
  /** Tallest the block may be, in px. */
  maxHeight?: number;
  className?: string;
  style?: CSSProperties;
}

export function FittedText({
  as: Tag = 'h1',
  text,
  max,
  phoneMax,
  min = 24,
  maxHeight = 200,
  className,
  style,
}: FittedTextProps) {
  const ref = useRef<HTMLHeadingElement & HTMLParagraphElement>(null);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return undefined;

    const fit = () => {
      let size = window.innerWidth <= 640 ? phoneMax : max;
      element.style.overflowWrap = 'normal';
      element.style.fontSize = `${size}px`;
      while (
        size > min &&
        (element.scrollWidth > element.clientWidth + 1 || element.offsetHeight > maxHeight)
      ) {
        size -= 2;
        element.style.fontSize = `${size}px`;
      }
      element.style.overflowWrap = 'anywhere';
    };

    fit();
    // The web font is wider than its fallback: fit again whenever a face finishes loading. The
    // page adds its stylesheet after this runs, so `fonts.ready` alone resolves too early.
    document.fonts?.addEventListener?.('loadingdone', fit);
    // A phone's address bar resizes the height alone, which cannot change the fit.
    let width = window.innerWidth;
    const refit = () => {
      if (window.innerWidth === width) return;
      width = window.innerWidth;
      fit();
    };
    window.addEventListener('resize', refit);
    return () => {
      document.fonts?.removeEventListener?.('loadingdone', fit);
      window.removeEventListener('resize', refit);
    };
  }, [text, max, phoneMax, min, maxHeight]);

  return (
    <Tag ref={ref} className={className} style={style}>
      {text}
    </Tag>
  );
}
