import { useEffect, useState } from 'react';

import type { Show } from '@/types/show-types';

import { useShowAttention } from './useShowAttention';

/**
 * MYK9-3254: how long a page gets to draw and take its first tap before the count is built. The
 * attention snapshot is the Show Desk's whole read pipeline; built beside Entry Forms on arrival
 * it blocked that page (measured about 1.6 s on a 517-entry show).
 */
export const ATTENTION_COUNT_DEFER_MS = 1200;

/** True once the browser has been idle for a moment after `delayMs`; falls back to the timer. */
function useAfterIdle(delayMs: number): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let idleHandle: number | undefined;
    const timer = window.setTimeout(() => {
      if (typeof window.requestIdleCallback === 'function') {
        idleHandle = window.requestIdleCallback(() => setReady(true), { timeout: 3000 });
      } else {
        setReady(true);
      }
    }, delayMs);
    return () => {
      window.clearTimeout(timer);
      if (idleHandle !== undefined) window.cancelIdleCallback(idleHandle);
    };
  }, [delayMs]);
  return ready;
}

function Publisher({ show }: { show: Show }) {
  useShowAttention(show);
  return null;
}

function DeferredPublisher({ show }: { show: Show }) {
  const ready = useAfterIdle(ATTENTION_COUNT_DEFER_MS);
  return ready ? <Publisher show={show} /> : null;
}

/**
 * Keeps the Needs Attention tab count current on every tab. Show Desk and Needs Attention already
 * build the snapshot for their own bodies and publish the count themselves, so only the other four
 * tabs mount this. Managers only (the shell that renders it is). Keyed by show, so a switch to
 * another show starts from no count rather than the last show's.
 */
export function AttentionCountPublisher({
  show,
  section,
}: {
  show: Show;
  section: string | undefined;
}) {
  if (section === undefined || section === 'attention') return null;
  return <DeferredPublisher key={show.id} show={show} />;
}
