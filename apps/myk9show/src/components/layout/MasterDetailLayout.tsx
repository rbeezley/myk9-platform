import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useDefaultLayout } from 'react-resizable-panels';

import { useMediaQuery } from '@/hooks/useMediaQuery';
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable';
import { EmbeddedDetailProvider } from './embeddedDetail';
import { LIST_PANEL_IDS, layoutKey, layoutStorage } from './masterDetailStorage';

/** Tailwind's `lg`. Below it the pane would be under ~300px once the sidebar takes its share. */
export const MASTER_DETAIL_QUERY = '(min-width: 1024px)';

const DETAIL_ONLY_IDS = ['detail'];

/** The list pane's starting width and drag limits, in any unit the panels accept ("38%", "320px"). */
export interface MasterDetailListSize {
  default: string;
  min: string;
  max: string;
}

const DEFAULT_LIST_SIZE: MasterDetailListSize = { default: '38%', min: '26%', max: '55%' };
/** Floor so a short window still leaves a usable split (matches the old fixed `min-h-[32rem]`). */
const MIN_SPLIT_HEIGHT_PX = 512;
/** Page bottom padding left under the split, so it stops at the page edge instead of the glass. */
const BOTTOM_GAP_PX = 16;

/**
 * Height that runs from the split's own top edge to the bottom of the viewport. Measured, because
 * what sits above it (page title, toolbar, banners) differs per route; a fixed `calc(100dvh - Nrem)`
 * is right for one header and leaves a blank band for any other (MYK9-2867).
 */
function useFillViewportHeight(enabled: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | undefined>(undefined);
  useLayoutEffect(() => {
    if (!enabled) return;
    const measure = () => {
      const el = ref.current;
      if (!el) return;
      const top = el.getBoundingClientRect().top;
      const viewport = window.visualViewport?.height ?? window.innerHeight;
      const next = Math.max(MIN_SPLIT_HEIGHT_PX, Math.round(viewport - top - BOTTOM_GAP_PX));
      setHeight(prev => (prev === next ? prev : next));
    };
    measure();
    window.addEventListener('resize', measure);
    // Content above the split can change height (filters wrap, banners appear) without a resize.
    const above = ref.current?.parentElement;
    const observer =
      above && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    if (above) observer?.observe(above);
    return () => {
      window.removeEventListener('resize', measure);
      observer?.disconnect();
    };
  }, [enabled]);
  return { ref, height };
}

interface MasterDetailLayoutProps {
  /** Unique per entity; the dragged pane sizes are remembered under it. */
  id: string;
  /** Search and filters. Pinned above the list in the split, so only the rows scroll. */
  listHeader?: ReactNode;
  /** The rows. With `listHeader`, rendered alone, full width, whenever no detail is open. */
  list: ReactNode;
  /** The open record, or null for none. The caller derives it from the route. */
  detail: ReactNode | null;
  listLabel: string;
  detailLabel: string;
  listSize?: MasterDetailListSize;
  /** Fixed height of the split; each pane scrolls on its own inside it. Omit to fill the viewport. */
  heightClassName?: string;
  /**
   * Fold the list away and give the detail the whole width. The detail stays in the same tree
   * position, so folding and unfolding never remounts it.
   */
  listHidden?: boolean;
}

/**
 * List on the left, open record on the right, with a draggable divider (wide screens only).
 *
 * Below `lg` this is a page hop, exactly as before: the detail replaces the list.
 * The route (not state held here) decides what is open, so deep links, refresh and the back
 * button keep working.
 */
export function MasterDetailLayout({
  id,
  listHeader,
  list,
  detail,
  listLabel,
  detailLabel,
  listSize = DEFAULT_LIST_SIZE,
  heightClassName,
  listHidden = false,
}: MasterDetailLayoutProps) {
  const isWide = useMediaQuery(MASTER_DETAIL_QUERY);
  const defaultLayout = useDefaultLayout({
    id: layoutKey(id),
    panelIds: listHidden ? DETAIL_ONLY_IDS : LIST_PANEL_IDS,
    storage: layoutStorage,
  });

  const fill = useFillViewportHeight(!heightClassName && Boolean(detail) && isWide);

  if (!detail) {
    return (
      <div className="space-y-6">
        {listHeader}
        {list}
      </div>
    );
  }
  if (!isWide) return <>{detail}</>;

  return (
    // The group sets an inline `height: 100%`, which beats a height class on it, so the fixed
    // height lives on this wrapper. Each pane then scrolls on its own inside it.
    // Position the scrollers so absolute children (including sr-only labels) stay contained
    // instead of extending the document and letting the whole workspace scroll out of view.
    <div
      ref={fill.ref}
      className={heightClassName ?? 'min-h-[32rem]'}
      style={heightClassName || fill.height === undefined ? undefined : { height: fill.height }}
      data-testid="master-detail-layout"
    >
      <ResizablePanelGroup orientation="horizontal" {...defaultLayout}>
        {/* Fixed slots (false when folded), so the detail panel keeps its position. */}
        {!listHidden && (
          <ResizablePanel
            id="list"
            defaultSize={listSize.default}
            minSize={listSize.min}
            maxSize={listSize.max}
          >
            <div role="region" aria-label={listLabel} className="flex h-full flex-col pr-1">
              {listHeader && <div className="shrink-0 pb-3">{listHeader}</div>}
              <div className="relative min-h-0 flex-1 overflow-y-auto">{list}</div>
            </div>
          </ResizablePanel>
        )}
        {!listHidden && <ResizableHandle aria-label={`Resize ${listLabel} and ${detailLabel}`} />}
        <ResizablePanel id="detail" minSize="40%">
          <div
            role="region"
            aria-label={detailLabel}
            className="relative h-full overflow-y-auto pl-1"
          >
            <EmbeddedDetailProvider value>{detail}</EmbeddedDetailProvider>
          </div>
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  );
}
