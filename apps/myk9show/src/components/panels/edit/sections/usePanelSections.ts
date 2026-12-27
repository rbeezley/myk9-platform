import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { scrollerOf, USER_INPUT_EVENTS, useSettledScroll } from './useSettledScroll';

/** Ask a sectioned panel to scroll to a section, or to one control inside it. */
export interface SectionRequest<T extends string> {
  section: T;
  /** DOM id of a control in that section; without it the section itself is brought to the top. */
  targetId?: string | undefined;
}

export const panelSectionDomId = (section: string) => `panel-section-${section}`;

/** A section is the current one once its top is this far up the panel, or within this many px. */
const CURRENT_LINE_FRACTION = 0.4;
const CURRENT_LINE_PX = 112;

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
 * which section is current, which have been current (so a heavy section can wait for that before it
 * loads), and the pending scroll.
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

  // One rule for loading: a section has loaded once it has been the current one.
  if (!visited.has(current)) setVisited(new Set(visited).add(current));

  const show = useCallback((next: SectionRequest<T>) => {
    setCurrent(next.section);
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
      if (area.height === 0 || heldRef.current) return;
      const line = area.top + Math.max(CURRENT_LINE_PX, area.height * CURRENT_LINE_FRACTION);
      let atTop = sections[0] as T;
      for (const section of sections) {
        const box = container
          .querySelector(`#${panelSectionDomId(section)}`)
          ?.getBoundingClientRect();
        if (box && box.top <= line) atTop = section;
      }
      const atEnd =
        scroller.scrollTop > 0 &&
        scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;
      setCurrent(atEnd ? (sections[sections.length - 1] as T) : atTop);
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
