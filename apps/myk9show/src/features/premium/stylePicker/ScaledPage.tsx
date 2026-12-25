import { useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * Shows a full page shrunk to the width of its box. The page is laid out at the window's own
 * width, so its media queries match what is drawn: a computer previews the computer page and a
 * phone the phone page. The picture cannot be clicked; only the box around it scrolls. The
 * transform keeps the page's own fixed bars inside the box.
 */
export function ScaledPage({ label, children }: { label: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ page: window.innerWidth, scale: 1 });

  useEffect(() => {
    const measure = () => {
      const width = box.current?.clientWidth ?? 0;
      const page = window.innerWidth;
      if (width > 0 && page > 0) setSize({ page, scale: Math.min(1, width / page) });
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    if (box.current) observer?.observe(box.current);
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  return (
    <div className="h-full overflow-hidden rounded-md border border-border [transform:translateZ(0)]">
      <div
        ref={box}
        className="h-full overflow-y-auto overflow-x-hidden bg-background"
        role="region"
        aria-label={label}
        tabIndex={0}
      >
        {/* No app bar in here, so the page's own sticky nav rests at the top of the box. */}
        <div
          inert
          style={{ width: size.page, zoom: size.scale, ['--app-top-inset' as string]: '0px' }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
