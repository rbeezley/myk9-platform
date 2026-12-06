/**
 * EntryListContent — drag-and-drop grid wrapper around SortableEntryCard.
 *
 * Moved into @myk9/ringside in PR E2d-2b. Host coupling reduced to:
 *  - `DogCard` is now a required slot prop (passed through to
 *    SortableEntryCard).
 *  - `hasPermission` is now typed against ringside's narrow
 *    `EntryListPermission` union.
 *
 * The drag-and-drop wiring (DndContext, SortableContext, sensors) is
 * unchanged — the page owns the sensors + handlers and threads them
 * here; this component just renders the DnD scaffolding.
 */

import React from 'react';
import type { ComponentType } from 'react';
import { Target } from 'lucide-react';
import { useLastHeight } from './useLastHeight';
import {
  DndContext,
  DragEndEvent,
  DragStartEvent,
  closestCenter,
  SensorDescriptor,
  SensorOptions,
  AutoScrollActivator,
} from '@dnd-kit/core';
import { SortableContext, rectSortingStrategy } from '@dnd-kit/sortable';
import { SortableEntryCard } from '../SortableEntryCard';
import type { Entry } from '../../../stores/entryStore';
import { issuedArmband } from '../../../utils/armband';
import type { EntryListPermission } from '../permissions';
import type {
  DogCardProps,
  EntryListFavorites,
  EntryListOwnership,
  EntryStatusControl,
} from '../pageProps';
import type { ClassInfo } from '../hooks/useEntryListData';
import { findInRingEntry, pendingByRunOrder } from '../runQueue';
import { useOptionalStableCallback, useStableCallback } from '../hooks/useStableCallback';

function isFavoriteEntry(entry: Entry, favorites: ReadonlySet<string>): boolean {
  const issued = issuedArmband(entry)?.trim();
  return Boolean(issued) && favorites.has(issued as string);
}

export interface EntryListContentProps {
  /** Filtered and sorted entries to display */
  entries: Entry[];
  /** Current active tab for empty state message */
  activeTab: 'pending' | 'completed';
  /** Whether drag mode is active */
  isDragMode: boolean;
  /** Class info for self-checkin setting */
  classInfo?: ClassInfo | null;
  /** Permission checker over the narrow EntryList-only union */
  hasPermission: (permission: EntryListPermission) => boolean;
  /** Handler for entry click (scoresheet navigation) */
  onEntryClick: (entry: Entry) => void;
  /** Handler for status badge click */
  onStatusClick: (e: React.MouseEvent, entryId: string) => void;
  /** Handler for reset menu click */
  onResetMenuClick: (e: React.MouseEvent, entryId: string) => void;
  /** Handler for showing self-checkin disabled dialog */
  onSelfCheckinDisabled: () => void;
  /** Handler for prefetch on hover */
  onPrefetch?: (entry: Entry) => void;
  /** Whether to show section badges (for combined view) */
  showSectionBadges?: boolean;
  /** DnD sensors */
  sensors: SensorDescriptor<SensorOptions>[];
  /** DnD drag start handler */
  onDragStart: (event: DragStartEvent) => void;
  /** DnD drag end handler */
  onDragEnd: (event: DragEndEvent) => Promise<void>;
  /** Handler to open drag mode (long press) */
  onOpenDragMode?: () => void;
  /** Optional exhibitor dog-favorite state for notification fanout */
  favorites?: EntryListFavorites;
  /** Optional ownership annotations (own-dog highlight + dogs-ahead pills). */
  ownership?: EntryListOwnership;
  /**
   * Render every card with its scoring affordances suppressed (MYK9-645).
   * Used for the "Not running" group: those dogs are visible, not scorable.
   */
  scoringDisabled?: boolean;
  /**
   * Lift the dog in the ring and the next dog to run into cards above the list
   * (MYK9-1086). The page turns this off for drag mode and while searching.
   */
  showNowAndNext?: boolean;
  /** What each card's status control does for this viewer (MYK9-1807). */
  statusControlFor?: (entry: Entry) => EntryStatusControl;
  /** Host-injected card primitive — passed through to SortableEntryCard. */
  DogCard: ComponentType<DogCardProps>;
}

/**
 * Shared content component for entry list grid with drag-and-drop support.
 * Used by both of EntryListPage's modes (single class and combined A/B).
 */
export const EntryListContent: React.FC<EntryListContentProps> = ({
  entries,
  activeTab,
  isDragMode,
  classInfo,
  hasPermission,
  onEntryClick,
  onStatusClick,
  onResetMenuClick,
  onSelfCheckinDisabled,
  onPrefetch,
  showSectionBadges = false,
  sensors,
  onDragStart,
  onDragEnd,
  onOpenDragMode,
  favorites,
  ownership,
  scoringDisabled = false,
  showNowAndNext: showNowAndNextProp = false,
  statusControlFor,
  DogCard,
}) => {
  // Track when entries first load to trigger stagger animation
  // Start with pending state (hidden), then switch to animating (stagger-in plays)
  const [isAnimating, setIsAnimating] = React.useState(false);
  const hasAnimatedRef = React.useRef(false);

  React.useEffect(() => {
    // Only trigger animation on first load of entries (not on subsequent updates)
    if (entries.length > 0 && !hasAnimatedRef.current) {
      hasAnimatedRef.current = true;
      // Double RAF ensures DOM is fully painted before animation class is added
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setIsAnimating(true);
        });
      });
    }
  }, [entries.length]);

  // MYK9-1970: a paper class names no next dog, and nothing claims one while the paper claim is
  // unknown: the plain list in running order, with no ring block or promoted card.
  const showNowAndNext = showNowAndNextProp && classInfo?.paperClaim === undefined;
  const [heroRef, lastHeroHeight] = useLastHeight<HTMLDivElement>();

  // Derived once per entries change, not per card or per render. The cards are
  // memoised, so nothing below may hand them a fresh object or callback.
  const { inRing, upNext, listEntries } = React.useMemo(() => {
    if (!showNowAndNext) return { inRing: null, upNext: null, listEntries: entries };
    const ring = findInRingEntry(entries);
    const next = pendingByRunOrder(entries)[0] ?? null;
    return {
      inRing: ring,
      upNext: next,
      listEntries: entries.filter(entry => entry.id !== ring?.id && entry.id !== next?.id),
    };
  }, [entries, showNowAndNext]);
  // SortableContext re-notifies every useSortable consumer when `items` changes
  // identity, so a fresh array per render re-rendered all 60 cards.
  const entryIds = React.useMemo(() => entries.map(entry => entry.id), [entries]);

  // The page re-creates some of these on every render (see useStableCallback).
  const stableEntryClick = useStableCallback(onEntryClick);
  const stableStatusClick = useStableCallback(onStatusClick);
  const stableResetMenuClick = useStableCallback(onResetMenuClick);
  const stableSelfCheckinDisabled = useStableCallback(onSelfCheckinDisabled);
  const stablePrefetch = useOptionalStableCallback(onPrefetch);
  const stableOpenDragMode = useOptionalStableCallback(onOpenDragMode);
  const onToggleFavoriteArmband = favorites?.onToggleFavoriteArmband;
  const stableToggleFavorite = useOptionalStableCallback(onToggleFavoriteArmband);

  // The card reads two class fields and one show field. The page rebuilds both
  // objects whenever any counter on them moves, which would re-render every card.
  const hasClassInfo = classInfo != null;
  const selfCheckin = classInfo?.selfCheckin;
  const registry = classInfo?.registry;
  const cardClassInfo = React.useMemo(
    () => (hasClassInfo ? { selfCheckin, registry } : null),
    [hasClassInfo, selfCheckin, registry]
  );

  const renderCard = (entry: Entry, variant?: 'hero' | 'next') => (
    <SortableEntryCard
      key={entry.id}
      entry={entry}
      scoringDisabled={scoringDisabled}
      isDragMode={isDragMode}
      classInfo={cardClassInfo}
      hasPermission={hasPermission}
      handleEntryClick={stableEntryClick}
      handleStatusClick={stableStatusClick}
      handleResetMenuClick={stableResetMenuClick}
      setSelfCheckinDisabledDialog={stableSelfCheckinDisabled}
      onPrefetch={stablePrefetch}
      sectionBadge={showSectionBadges ? (entry.section as 'A' | 'B' | null) : undefined}
      onOpenDragMode={stableOpenDragMode}
      {...(variant ? { variant } : {})}
      {...(statusControlFor ? { statusControl: statusControlFor(entry) } : {})}
      {...(favorites
        ? {
            isFavorite: isFavoriteEntry(entry, favorites.favoriteArmbands),
            onToggleFavorite: stableToggleFavorite,
          }
        : {})}
      {...(ownership?.ownEntryIds.has(entry.id)
        ? {
            isOwnEntry: true,
            dogsAhead: ownership.dogsAheadByEntryId.get(entry.id) ?? null,
            conflictLabel: ownership.conflictLabelByEntryId?.get(entry.id) ?? null,
          }
        : {})}
      DogCard={DogCard}
    />
  );
  const sectionLabel = (text: string) => (
    <h2 className="mb-2 mt-1 px-1 text-sm font-semibold text-muted-foreground">{text}</h2>
  );

  if (entries.length === 0) {
    return (
      <div className="px-3 py-8 text-center text-muted-foreground">
        <h2>No {activeTab} entries</h2>
        <p>
          {activeTab === 'pending'
            ? 'All entries have been scored.'
            : 'No entries have been scored yet.'}
        </p>
      </div>
    );
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      autoScroll={{
        // Enable scrolling as soon as dragging starts (not just when pointer near edge)
        activator: AutoScrollActivator.Pointer,
        // Start scrolling when within 100px of edge (more generous than default)
        threshold: { x: 0, y: 0.15 },
        // Faster acceleration for quicker scrolling to end of long lists
        acceleration: 15,
        // More frequent scroll updates for smoother experience
        interval: 5,
      }}
    >
      {/* rectSortingStrategy, NOT verticalListSortingStrategy: the container is
          `grid-cols-1 md:grid-cols-2` (MYK9-1086; was sm:2 lg:3), and the vertical strategy
          assumes single-column stacking. Above 640px -- a phone in landscape at
          ringside, or any tablet -- it computed drop previews and translate
          offsets against the wrong axis, so cards jumped to visibly wrong slots
          and reorder was unusable on every layout except one column. */}
      <SortableContext items={entryIds} strategy={rectSortingStrategy}>
        {!showNowAndNext && <h2 className="sr-only">Entries</h2>}
        {showNowAndNext && (
          <div className="mb-4 flex flex-col">
            {sectionLabel('In the ring')}
            {inRing ? (
              <div ref={heroRef}>{renderCard(inRing, 'hero')}</div>
            ) : (
              // As tall as the hero card it replaces: at a fixed 70px, every dog leaving
              // and entering the ring shifted the whole list ~90px up and back, which read
              // as the page bouncing (owner, 2026-10-09). The class floor covers the
              // first render, before any hero has been measured.
              <div
                className="flex min-h-[7.5rem] items-center gap-3 rounded-2xl border-2 border-dashed border-primary/30 bg-primary/[0.05] p-3 max-md:min-h-[10.5rem]"
                style={lastHeroHeight ? { minHeight: lastHeroHeight } : undefined}
                data-testid="ring-clear"
              >
                <div className="flex h-12 w-12 items-center justify-center rounded-xl border-2 border-dashed border-primary/40 text-primary">
                  <Target size={22} aria-hidden="true" />
                </div>
                <div>
                  <p className="text-base font-bold text-foreground">Ring is clear</p>
                  <p className="text-sm text-muted-foreground">Waiting for the next dog</p>
                </div>
              </div>
            )}
            {upNext && (
              <>
                <div className="mt-4">{sectionLabel('Up next')}</div>
                {renderCard(upNext, 'next')}
              </>
            )}
            {listEntries.length > 0 && <div className="mt-4">{sectionLabel('Then')}</div>}
          </div>
        )}
        <div
          className={`grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-4 ${isAnimating ? 'stagger-children' : 'stagger-pending'} ${isDragMode ? 'drag-mode' : ''}`}
        >
          {listEntries.map(entry => renderCard(entry))}
        </div>
      </SortableContext>
    </DndContext>
  );
};

export default EntryListContent;
