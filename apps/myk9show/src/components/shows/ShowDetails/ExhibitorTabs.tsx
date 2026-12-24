import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { PrimaryTabs, type PrimaryTabDef } from '@/components/common/PrimaryTabs';
import { usePublishedHeightVar } from '@/hooks/usePublishedHeightVar';
import {
  EXHIBITOR_TABS_CLASS,
  EXHIBITOR_TAB_STRIP_CLASS,
  EXHIBITOR_TAB_STRIP_HEIGHT_VAR,
} from './showStickyLayout';

interface ExhibitorTabsProps {
  tabs: PrimaryTabDef[];
  value: string;
  onValueChange: (tab: string) => void;
  children: ReactNode;
}

/**
 * The exhibitor's four tabs, pinned while scrolling (MYK9-3463). Choosing a tab from further down
 * one starts the next at its top, not at the same scroll offset. A link with an anchor does not
 * come through here, so it still lands on its section.
 */
export function ExhibitorTabs({ tabs, value, onValueChange, children }: ExhibitorTabsProps) {
  const root = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    strip.current = root.current?.querySelector<HTMLElement>('[data-tab-layout]') ?? null;
  }, []);
  // The strip wraps to two rows with large text, so what scrolls under it is told its height.
  usePublishedHeightVar(strip, EXHIBITOR_TAB_STRIP_HEIGHT_VAR);

  const choose = (tab: string) => {
    const pinned =
      !!root.current &&
      !!strip.current &&
      strip.current.getBoundingClientRect().top > root.current.getBoundingClientRect().top + 1;
    onValueChange(tab);
    if (pinned) root.current?.scrollIntoView({ block: 'start' });
  };

  return (
    <div ref={root} className={EXHIBITOR_TABS_CLASS}>
      <PrimaryTabs
        tabs={tabs}
        value={value}
        onValueChange={choose}
        stripClassName={EXHIBITOR_TAB_STRIP_CLASS}
        fit
        wrapRows
      >
        {children}
      </PrimaryTabs>
    </div>
  );
}
