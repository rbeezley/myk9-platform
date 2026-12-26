/**
 * Where the current step's target is, and where its card goes. The targets are the page's own
 * elements, so this follows them as they load, scroll and reflow.
 */
import { useLayoutEffect, useState, type RefObject } from 'react';
import { TOUR_TARGETS, type TourStep } from './tourSteps';

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Below this the card is a sheet along the bottom. */
const PHONE_MAX_WIDTH = 640;
const CARD_WIDTH = 380;
const GAP = 14;
const EDGE = 12;
/** A target this tall gets the card beside it, not under it. */
const TALL = 200;
const PADDING = 4;
/** Catches panels that load after the step opens; scroll and resize are followed at once. */
const REMEASURE_MS = 250;

const find = (mark: string) => document.querySelector<HTMLElement>(`[data-tour="${mark}"]`);

/** The step's elements; a target that has not loaded falls back to the Show Desk tab. */
function findTargets(step: TourStep, viewportWidth: number): HTMLElement[] {
  const found = step
    .targets(viewportWidth)
    .map(find)
    .filter((element): element is HTMLElement => element !== null);
  if (found.length > 0) return found;
  const fallback = find(TOUR_TARGETS.desk);
  return fallback ? [fallback] : [];
}

function spotlightBox(rects: readonly DOMRect[], width: number, height: number): Box | null {
  if (rects.length === 0) return null;
  const left = Math.max(2, Math.min(...rects.map(r => r.left)) - PADDING);
  const top = Math.max(1, Math.min(...rects.map(r => r.top)) - PADDING);
  const right = Math.min(width - 2, Math.max(...rects.map(r => r.right)) + PADDING);
  const bottom = Math.min(height - 2, Math.max(...rects.map(r => r.bottom)) + PADDING);
  return { left, top, width: right - left, height: bottom - top };
}

export type CardPosition = { left?: number; top: number; bottom?: 'auto' };

/** `null` leaves the card to its own classes: the phone's bottom sheet. */
export function cardPosition(
  target: Box | null,
  cardHeight: number,
  width: number,
  height: number
): CardPosition | null {
  if (width < PHONE_MAX_WIDTH) {
    // The sheet moves to the top when it would cover what it is describing.
    const covers = target !== null && target.top + target.height > height - cardHeight - EDGE;
    return covers ? { top: EDGE, bottom: 'auto' } : null;
  }
  const clampLeft = (left: number) => Math.max(EDGE, Math.min(width - CARD_WIDTH - EDGE, left));
  const clampTop = (top: number) => Math.max(EDGE, Math.min(height - cardHeight - EDGE, top));
  if (!target) {
    return { left: clampLeft((width - CARD_WIDTH) / 2), top: clampTop((height - cardHeight) / 2) };
  }
  if (target.height > TALL) {
    return {
      left: clampLeft(target.left + target.width + GAP),
      top: clampTop(target.top + 40),
    };
  }
  return {
    left: clampLeft(target.left + target.width / 2 - CARD_WIDTH / 2),
    top: clampTop(target.top + target.height + GAP),
  };
}

export function useTourPosition(step: TourStep, card: RefObject<HTMLElement | null>) {
  const [position, setPosition] = useState<{
    spot: Box | null;
    card: CardPosition | null;
    phone: boolean;
  }>({ spot: null, card: null, phone: window.innerWidth < PHONE_MAX_WIDTH });

  useLayoutEffect(() => {
    const measure = () => {
      const width = window.innerWidth;
      const height = window.innerHeight;
      const rects = findTargets(step, width).map(element => element.getBoundingClientRect());
      const spot = spotlightBox(rects, width, height);
      const next = {
        spot,
        card: cardPosition(spot, card.current?.offsetHeight ?? 0, width, height),
        phone: width < PHONE_MAX_WIDTH,
      };
      setPosition(current => (JSON.stringify(current) === JSON.stringify(next) ? current : next));
    };
    // The tab strip scrolls sideways on some widths; bring the target into it first. Not the
    // schedule column: scrolling to a tall target drags the whole page away from the tabs.
    const first = findTargets(step, window.innerWidth)[0];
    if (first && first.offsetHeight <= TALL) {
      first.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    }
    // Next frame, once the card holds this step's words and has its new height.
    const frame = window.requestAnimationFrame(measure);
    const timer = window.setInterval(measure, REMEASURE_MS);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearInterval(timer);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [step, card]);

  return position;
}
