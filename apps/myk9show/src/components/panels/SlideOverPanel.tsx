import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, ChevronLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { FormSkeleton } from '@/components/common/SkeletonLoaders';
import { useRegisterActionBar } from '@/hooks/useRegisterActionBar';
import {
  isTopmostOverlay,
  lockBodyScroll,
  popOpenOverlay,
  pushOpenOverlay,
  releaseBodyScrollIfNoOverlays,
} from '@/lib/overlayStack';

export interface SlideOverPanelProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl' | '2xl';
  side?: 'left' | 'right';
  showBackButton?: boolean;
  onBack?: () => void;
  loading?: boolean;
  className?: string;
  headerActions?: React.ReactNode;
  footer?: React.ReactNode;
  preventClose?: boolean;
  /**
   * Fires once the panel has finished closing and left the DOM, after focus has
   * gone back to its opener. A caller that opens another slide-out as this one
   * closes waits for it, so only one slide-out is ever on screen.
   */
  onExited?: () => void;
  /**
   * Where focus goes on close when nothing on the page opened the panel (focus was on
   * <body>), e.g. a panel opened on arrival (MYK9-3326). Without it focus is dropped.
   */
  returnFocusFallbackRef?: React.RefObject<HTMLElement | null> | undefined;
  /**
   * Render into <body> instead of inline (MYK9-1666). Only for a panel whose host sits
   * inside a stacking context (a `sticky z-10` header) that would trap the panel's z-50
   * under root-level sticky chrome. Off by default: a portaled panel also sits above
   * root-level z-50 notices such as the offline banner.
   */
  portal?: boolean;
}

// Matches the `duration-300` slide/fade classes below; the panel stays mounted
// for this long after `open` goes false.
const PANEL_ANIMATION_MS = 300;

/**
 * True when `el` is on the page BEHIND this panel: inside the same top-level
 * tree as the panel, but outside the overlay. Inline, the tree is found from the overlay
 * itself; for a `portal` panel the overlay is a child of <body>, so it is found from
 * `anchor`, a hidden marker rendered where the panel sits in the React tree.
 * A portaled popup lives in its own child of <body>, so it is never "behind".
 */
function isBehindPanel(
  el: Element | null,
  overlay: Element | null | undefined,
  anchor: Element | null
): boolean {
  if (!el || !overlay || el === document.body || overlay.contains(el)) return false;
  let root: Element = anchor ?? overlay;
  while (root.parentElement && root.parentElement !== document.body) root = root.parentElement;
  return root.contains(el);
}

const sizeClasses = {
  sm: 'w-full md:max-w-md',
  md: 'w-full md:max-w-lg',
  lg: 'w-full md:max-w-2xl',
  xl: 'w-full md:max-w-4xl',
  // MYK9-3657: 1040px, room for a section list beside the form.
  '2xl': 'w-full md:max-w-[65rem]',
};

// Premium design constants - solid, consistent with our design system
const appleDesign = {
  // Backdrop with subtle blur but solid panel
  backdropBlur: 'backdrop-blur-sm', // Lighter backdrop blur
  panelBackground: 'bg-card', // Solid card background - consistent with design system
  borderRadius: 'rounded-xl', // 12px radius from design tokens
  shadow: 'shadow-xl', // Strong shadow for depth
  headerBackground: 'bg-card', // Solid header background
  headerBorder: 'border-b border-border', // Clean separator
  footerBackground: 'bg-card', // Solid footer background
  footerBorder: 'border-t border-border', // Clean separator
  border: 'border-l border-border', // Subtle left border
  animation: {
    duration: 'duration-300', // Preferred timing
    easing: 'ease-apple', // standard easing
  },
  typography: {
    title: 'text-lg font-semibold tracking-tight', // clean typography
    subtitle: 'text-sm font-medium text-muted-foreground',
  },
};

export const SlideOverPanel: React.FC<SlideOverPanelProps> = ({
  open,
  onClose,
  title,
  subtitle,
  children,
  size = 'lg',
  side = 'right',
  showBackButton = false,
  onBack,
  loading = false,
  className,
  headerActions,
  footer,
  preventClose = false,
  onExited,
  returnFocusFallbackRef,
  portal = false,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const actionBarRef = useRegisterActionBar<HTMLDivElement>();
  // Stable per-instance id for the open-panel stack (topmost-only Escape).
  const panelIdRef = useRef<symbol>(Symbol('slide-over-panel'));
  const openFocusBaselineRef = useRef<HTMLElement | null>(null);
  // Per-instance: panels nest (a row's Edit opens over a list panel), and a
  // hardcoded id made the inner dialog borrow the outer panel's heading.
  const titleId = useId();
  const wasOpenRef = useRef(false);
  // Initialize mounted to true - portal is always ready in modern React
  const [mounted] = useState(true);
  const anchorRef = useRef<HTMLSpanElement>(null);
  const [isAnimating, setIsAnimating] = useState(false);

  // Track open prop changes using render-time sync for animation state
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setIsAnimating(true);
    }
  }

  // Capture the element that had focus before the opening subtree's effects
  // run. A child may autofocus a control rendered in a portal during mount;
  // capturing from the opening render lets the delayed fallback respect that
  // focus just as it respects a later user-driven focus change.
  if (open && !wasOpenRef.current) {
    openFocusBaselineRef.current = document.activeElement as HTMLElement | null;
  } else if (!open) {
    openFocusBaselineRef.current = null;
  }
  wasOpenRef.current = open;

  // Return focus to whatever opened this panel once it closes, instead of
  // dropping the user on <body> at the top of the page (WCAG 2.4.3): the panel
  // traps focus while open, so nothing else restores it (MYK9-165).
  const returnFocusRef = useRef<HTMLElement | null>(null);

  // Attempts the return, and gives up quietly unless focus has actually fallen
  // on the floor. The target is only cleared once it has been focused, so an
  // attempt made while the panel is still closing (focus is still on a live
  // control inside it) costs nothing and the later attempt still fires.
  // MYK9-3326: a panel opened with no opener on the page (focus on <body>, e.g. opened on
  // arrival) returns focus to the caller's fallback instead. Read when the panel closes, not
  // when it opens: the fallback may mount, or remount, while the panel is up. Armed only by
  // an open, so mounting a closed panel never moves focus.
  const fallbackRef = useRef(returnFocusFallbackRef);
  useEffect(() => {
    fallbackRef.current = returnFocusFallbackRef;
  });
  const fallbackArmedRef = useRef(false);

  const returnFocus = useCallback(() => {
    const opener = returnFocusRef.current;
    // A page heading is never the opener: it was focused to announce a step (MYK9-3327).
    const usesFallback =
      !opener ||
      opener === document.body ||
      (!!fallbackRef.current && /^H[1-6]$/.test(opener.tagName));
    if (usesFallback && !(fallbackArmedRef.current && fallbackRef.current)) return;

    // A tick, so focus has settled after the panel's DOM was removed.
    setTimeout(() => {
      if (returnFocusRef.current !== opener) return;
      const target = usesFallback ? fallbackRef.current?.current : opener;
      if (!target?.isConnected) return;
      const active = document.activeElement;
      // Focus on a live element belongs to whatever the close handed it to —
      // another dialog, or the page a navigating close landed on.
      if (active && active !== document.body && active.isConnected) return;
      returnFocusRef.current = null;
      fallbackArmedRef.current = false;
      target.focus();
    }, 0);
  }, []);

  // Latest `onExited`, read when the exit lands: an inline callback must not
  // re-run (and so cancel) the effect that schedules it.
  const onExitedRef = useRef(onExited);
  useEffect(() => {
    onExitedRef.current = onExited;
  });
  const exitPendingRef = useRef(false);

  useEffect(() => {
    if (open) {
      exitPendingRef.current = true;
      returnFocusRef.current = document.activeElement as HTMLElement | null;
      fallbackArmedRef.current = true;
      // Some callers remount the panel subtree on open/close (AddDogPanel keys
      // on `open`), destroying this instance before the closed branch below
      // ever runs.
      return returnFocus;
    }

    // Otherwise the trigger is the panel actually leaving the DOM
    // (`!open && !isAnimating` is what renders null below) rather than a delay
    // racing the close animation: until then the focused control inside the
    // panel is still mounted, and taking focus from it would be wrong.
    if (isAnimating) return;
    returnFocus();
    if (!exitPendingRef.current) return;
    exitPendingRef.current = false;
    // Queued after returnFocus's tick, so a panel opened from here records the
    // opener as its own return target rather than <body>.
    const exited = setTimeout(() => onExitedRef.current?.(), 0);
    return () => clearTimeout(exited);
  }, [open, isAnimating, returnFocus]);

  // Handle focus management and cleanup animations
  useEffect(() => {
    if (open) {
      // Focus management - focus the panel container first, then first input
      const activeElementAtOpen = openFocusBaselineRef.current;
      const timer = setTimeout(() => {
        const active = document.activeElement;
        const overlay = panelRef.current?.parentElement;
        // Focus on the page behind this modal panel is never a choice the user
        // made: a menu that opened the panel hands focus back to its trigger as
        // it closes (MYK9-1081). That trigger, not the vanished menu item, is
        // where focus goes back on close.
        const behind = isBehindPanel(active, overlay, anchorRef.current);
        const opener = returnFocusRef.current;
        if (behind && (!opener || !opener.isConnected || opener === document.body)) {
          returnFocusRef.current = active as HTMLElement;
        }
        // Otherwise respect a focus change made since opening: into the panel,
        // or into a control rendered in a portal outside the panel subtree.
        if (active !== activeElementAtOpen && active !== document.body && !behind) return;

        if (panelRef.current) {
          // Focus the first focusable element in the panel
          const firstFocusable = panelRef.current.querySelector(
            'input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
          ) as HTMLElement;
          if (firstFocusable) {
            firstFocusable.focus();
          } else {
            panelRef.current.focus();
          }
        }
      }, PANEL_ANIMATION_MS);
      return () => clearTimeout(timer);
    } else {
      const timer = setTimeout(() => setIsAnimating(false), PANEL_ANIMATION_MS);
      return () => clearTimeout(timer);
    }
  }, [open]);

  // Track this instance's position in the open-panel stack, and lock body
  // scroll while ANY panel is open. Deliberately depends ONLY on `open` — an
  // inline `onClose`/`preventClose` prop (new identity every parent render)
  // must not re-push this panel's id while another panel is open above it, or
  // it would jump to the top of the stack and steal Escape from the panel
  // that actually opened later. The body-scroll lock follows the same rule --
  // closing a nested panel must not unlock scroll while an outer panel is still
  // open -- but the release now lives in `overlayStack` so that whichever
  // overlay empties the stack performs it, whatever the unmount order.
  useEffect(() => {
    const panelId = panelIdRef.current;
    if (open) {
      pushOpenOverlay(panelId);
      lockBodyScroll();
    }
    return () => {
      popOpenOverlay(panelId);
      releaseBodyScrollIfNoOverlays();
    };
  }, [open]);

  // Handle escape key and focus trapping
  useEffect(() => {
    const panelId = panelIdRef.current;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!open || !panelRef.current) return;

      if (e.key === 'Escape' && !preventClose) {
        // Only the topmost open overlay responds — see overlayStack above.
        if (!isTopmostOverlay(panelId)) return;
        onClose();
        return;
      }

      // Focus trap: handle Tab key
      if (e.key === 'Tab') {
        // Only the topmost open overlay traps focus. A panel opened over this one sits inside
        // this panel's DOM, so without this the outer trap moves focus out from under it.
        if (!isTopmostOverlay(panelId)) return;
        // A host may keep a form mounted but `hidden` and `inert` behind a
        // sub-mode (MYK9-1081); its controls are not stops, or Tab would land
        // on one and leave the modal.
        const focusableElements = Array.from(
          panelRef.current.querySelectorAll<HTMLElement>(
            'input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
          )
        ).filter(el => !el.closest('[hidden],[inert]'));
        const firstFocusable = focusableElements[0] as HTMLElement;
        const lastFocusable = focusableElements[focusableElements.length - 1] as HTMLElement;

        if (e.shiftKey) {
          // Shift+Tab: if focused on first element, go to last
          if (document.activeElement === firstFocusable) {
            e.preventDefault();
            lastFocusable?.focus();
          }
        } else {
          // Tab: if focused on last element, go to first
          if (document.activeElement === lastFocusable) {
            e.preventDefault();
            firstFocusable?.focus();
          }
        }
      }
    };

    if (open) {
      document.addEventListener('keydown', handleKeyDown);
    }

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose, preventClose]);

  // Handle backdrop click with more precise event handling
  const handleBackdropClick = (e: React.MouseEvent) => {
    // Only close if clicking the backdrop itself, not child elements
    if (e.target === e.currentTarget && !preventClose) {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
  };

  if (!mounted || (!open && !isAnimating)) {
    return null;
  }

  const isLeft = side === 'left';

  const panelContent = (
    <div
      className={cn(
        // Clean backdrop - consistent with our design system
        'fixed inset-0 z-50 bg-black/50',
        appleDesign.backdropBlur,
        // Signature animation timing
        `transition-all ${appleDesign.animation.duration} ${appleDesign.animation.easing}`,
        open ? 'opacity-100' : 'opacity-0'
      )}
      onClick={handleBackdropClick}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      {/* Desktop: Slide from selected side */}
      <div
        className={cn(
          // Solid panel - consistent with our design system
          'fixed inset-y-0 flex flex-col slide-over-panel',
          isLeft ? 'left-0' : 'right-0',
          // Solid background matching our card system
          appleDesign.panelBackground,
          // Premium border and shadow
          isLeft ? 'border-r border-border' : appleDesign.border,
          appleDesign.shadow,
          // Size classes: full width below md, capped at `size` from md up
          sizeClasses[size],
          // Mobile (below md): full screen, square corners; rounded edge from md up
          isLeft ? 'rounded-none md:rounded-r-xl' : 'rounded-none md:rounded-l-xl',
          // Animation - remove transform when open to prevent stacking context issues
          // (transforms create new containing blocks that break Select dropdown positioning)
          `transition-all ${appleDesign.animation.duration} ${appleDesign.animation.easing}`,
          open ? '' : isLeft ? '-translate-x-full' : 'translate-x-full',
          className
        )}
        ref={panelRef}
        tabIndex={-1}
      >
        {/* Clean Header - consistent with design system */}
        <div
          className={cn('flex-shrink-0', appleDesign.headerBackground, appleDesign.headerBorder)}
        >
          <div className="flex items-center justify-between px-6 py-5">
            {' '}
            {/* Increased padding for proper spacing */}
            <div className="flex items-center gap-3 min-w-0 flex-1">
              {showBackButton && onBack && (
                <Button variant="ghost" size="sm" onClick={onBack} className="gap-1 -ml-2">
                  <ChevronLeft className="h-4 w-4" />
                  Back
                </Button>
              )}
              <div className="min-w-0 flex-1">
                <h2 id={titleId} className={appleDesign.typography.title}>
                  {title}
                </h2>
                {subtitle && <p className={appleDesign.typography.subtitle}>{subtitle}</p>}
              </div>
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              {headerActions}
              {!preventClose && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={onClose}
                  className="-my-2 -mr-2 h-12 w-12 p-0"
                  aria-label="Close panel"
                >
                  <X className="h-5 w-5" />
                </Button>
              )}
            </div>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-auto">
          {loading ? (
            <div role="status" aria-label={`Loading ${title}`} className="p-6">
              <FormSkeleton />
            </div>
          ) : (
            children
          )}
        </div>

        {/* Clean Footer - consistent with design system */}
        {footer && (
          <div
            ref={actionBarRef}
            className={cn(
              'flex-shrink-0 px-6 py-4',
              appleDesign.footerBackground,
              appleDesign.footerBorder
            )}
          >
            {footer}
          </div>
        )}
      </div>
    </div>
  );

  if (portal) {
    // To <body> so the panel's z-50 competes at the root stacking context: inline, a
    // `sticky z-10` host would trap it under the at-show feed (z-40) and cover Close.
    // Base UI popups also portal to <body> and mount later, so they stack above it.
    return (
      <>
        <span ref={anchorRef} hidden data-slide-over-anchor="" />
        {createPortal(panelContent, document.body)}
      </>
    );
  }

  // Render directly - fixed positioning handles layering, and this allows
  // Base UI components (Select, etc.) to work properly with their own portals
  return panelContent;
};

export default SlideOverPanel;
