import { useEffect, useRef, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { PrimaryTabs, type PrimaryTabDef } from '@/components/common/PrimaryTabs';
import { EXHIBITOR_TABS_CLASS, EXHIBITOR_TAB_STRIP_CLASS } from './showStickyLayout';

interface ExhibitorTabsProps {
  tabs: PrimaryTabDef[];
  value: string;
  onValueChange: (tab: string) => void;
  children: ReactNode;
}

/**
 * The exhibitor's four tabs, pinned while scrolling (MYK9-3463). Choosing a tab, or following a
 * link to Classes or Trials, from further down starts at the top of the tab, not at the same scroll offset.
 * On a fresh load the tabs are not pinned yet, so nothing moves.
 */
export function ExhibitorTabs({ tabs, value, onValueChange, children }: ExhibitorTabsProps) {
  const root = useRef<HTMLDivElement>(null);
  const { hash, key } = useLocation();

  const isPinned = () => {
    const strip = root.current?.querySelector<HTMLElement>('[data-tab-layout]');
    return (
      !!strip && strip.getBoundingClientRect().top > root.current!.getBoundingClientRect().top + 1
    );
  };
  const toTop = () => root.current?.scrollIntoView({ block: 'start' });

  // Schedule shows only what its link names, so the tab's top is where `#classes` / `#trials` land.
  useEffect(() => {
    if ((hash === '#classes' || hash === '#trials') && isPinned()) toTop();
    // `key` changes on every navigation, so the same link works twice.
  }, [hash, key]);

  const choose = (tab: string) => {
    const pinned = isPinned();
    onValueChange(tab);
    if (pinned) toTop();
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
