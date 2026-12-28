import { useLayoutEffect, useState } from 'react';
import { isPracticeSite } from '@/config/siteEnvironment';

const HEIGHT_VAR = '--practice-banner-height';

/**
 * INTENT: a tester must never mistake the practice site for the live one, so this is on every
 * page and cannot be dismissed (MYK9-3709).
 *
 * Fixed at the very top. It publishes its height for the fixed header and bars below it
 * (index.css), and its own spacer pushes the page's content down.
 */
export function PracticeSiteBanner() {
  const [node, setNode] = useState<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (!node) return;
    const root = document.documentElement;
    const publish = () => root.style.setProperty(HEIGHT_VAR, `${node.offsetHeight}px`);
    publish();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(publish);
    observer?.observe(node);
    return () => {
      observer?.disconnect();
      root.style.removeProperty(HEIGHT_VAR);
    };
  }, [node]);

  if (!isPracticeSite()) return null;

  return (
    <>
      {/* z-40: below dialogs and sheets, like the other top banners. */}
      <div
        ref={setNode}
        role="note"
        className="fixed inset-x-0 top-0 z-40 bg-amber-500 px-4 py-2 text-center text-sm text-stone-900"
      >
        <strong>Practice site.</strong> The shows here are made up and no card is charged.
      </div>
      <div aria-hidden className="h-[var(--practice-banner-height,0px)]" />
    </>
  );
}
