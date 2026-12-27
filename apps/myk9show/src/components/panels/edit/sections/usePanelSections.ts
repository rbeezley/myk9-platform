import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { scrollerOf, USER_INPUT_EVENTS, useSettledScroll } from './useSettledScroll';

/** Ask a sectioned panel to scroll to a section, or to one control inside it. */
export interface SectionRequest<T extends string> {
  section: T;
  /** DOM id of a control in that section; without it the section itself is brought to the top. */
  targetId?: string | undefined;
}

export const panelSectionDomId = (section: string) => `panel-section-${section}`;

/** A section is the current one once its top is within this many px of the panel's top. */
const CURRENT_LINE_PX = 112;
/** A section counts as reached once its top is this far up the panel, so lazy content loads. */
const REACHED_FRACTION = 0.6;

/**
 * Where the secretary was. The panel holds it above the form, which is swapped for a skeleton
 * while it saves, so she comes back to the same section with the same sections loaded.
 */
export interface SectionMemory<T extends string> {
  read: () => SectionPlace<T> | null;
  write: (place: SectionPlace<T>) => void;
}

interface SectionPlace<T extends string> {
  current: T;
  visited: ReadonlySet<T>;
}

export function createSectionMemory<T extends string>(): SectionMemory<T> {
  let place: SectionPlace<T> | null = null;
  return {
    read: () => place,
    write: next => {
      place = next;
    },
  };
}

/**
 * State for an edit panel shown as one scrolling page with a list that jumps to its sections:
 * which section is current, which have been reached (so a section can put off its own reads until
 * then), and the pending scroll.
 */
export function usePanelSections<T extends string>(
  sections: readonly T[],
  /** A jump asked for from outside (a deep link, a failed Save). A new object jumps again. */
  request: SectionRequest<T> | null = null,
  onRequestHandled?: () => void,
  memory?: SectionMemory<T>
) {
  const top = sections[0] as T;
  const remembered = memory?.read();
  const first = request?.section ?? remembered?.current ?? top;
  const containerRef = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState<T>(first);
  const [visited, setVisited] = useState<ReadonlySet<T>>(
    () => new Set([...(remembered?.visited ?? []), first])
  );
  const [pending, setPending] = useState<SectionRequest<T> | null>(
    () => request ?? (first === top ? null : { section: first })
  );
  // While set, the current section is the one asked for: a short last section can never reach the
  // top, and the highlight must still say what was picked. The secretary's own input releases it.
  const heldRef = useRef(request !== null);

  useEffect(() => {
    memory?.write({ current, visited });
  }, [memory, current, visited]);

  const show = useCallback((next: SectionRequest<T>) => {
    setCurrent(next.section);
    setVisited(seen => (seen.has(next.section) ? seen : new Set(seen).add(next.section)));
    setPending(next);
  }, []);
  const jumpTo = useCallback(
    (section: T, targetId?: string) => {
      heldRef.current = true;
      show({ section, targetId });
    },
    [show]
  );

  const [seenRequest, setSeenRequest] = useState(request);
  if (request !== seenRequest) {
    setSeenRequest(request);
    if (request) show(request);
  }
  useEffect(() => {
    if (request) heldRef.current = true;
  }, [request]);

  const scroll = useMemo(
    () =>
      pending && {
        targetId: pending.targetId ?? panelSectionDomId(pending.section),
        block: pending.targetId ? ('center' as const) : ('start' as const),
      },
    [pending]
  );
  useSettledScroll(scroll, () => {
    setPending(null);
    onRequestHandled?.();
  });

  useEffect(() => {
    const container = containerRef.current;
    const scroller = container && scrollerOf(container);
    if (!container || !scroller) return;

    const measure = () => {
      const area = scroller.getBoundingClientRect();
      if (area.height === 0) return;
      const reached: T[] = [];
      let atTop = sections[0] as T;
      // At the end of the scroll an unloaded section has no height and can never climb higher,
      // so everything on screen there counts as reached.
      const atEnd = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;
      for (const section of sections) {
        const box = container
          .querySelector(`#${panelSectionDomId(section)}`)
          ?.getBoundingClientRect();
        if (!box) continue;
        const line = atEnd ? area.bottom : area.top + area.height * REACHED_FRACTION;
        if (box.top <= line && box.bottom >= area.top) {
          reached.push(section);
        }
        if (box.top <= area.top + CURRENT_LINE_PX) atTop = section;
      }
      setVisited(seen =>
        reached.every(section => seen.has(section)) ? seen : new Set([...seen, ...reached])
      );
      if (heldRef.current) return;
      setCurrent(atEnd && scroller.scrollTop > 0 ? (sections[sections.length - 1] as T) : atTop);
    };
    const release = () => {
      heldRef.current = false;
    };

    scroller.addEventListener('scroll', measure, { passive: true });
    for (const type of USER_INPUT_EVENTS) scroller.addEventListener(type, release, true);
    // Sections grow as their reads land, which moves what is in view without a scroll.
    const resized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    resized?.observe(container);
    return () => {
      scroller.removeEventListener('scroll', measure);
      for (const type of USER_INPUT_EVENTS) scroller.removeEventListener(type, release, true);
      resized?.disconnect();
    };
  }, [sections]);

  return { containerRef, current, visited, jumpTo };
}
