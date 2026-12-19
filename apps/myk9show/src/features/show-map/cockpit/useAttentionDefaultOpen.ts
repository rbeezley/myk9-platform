import { useState } from 'react';

import { namedWhenFolded } from './attentionKinds';
import type { SecretaryCockpitAttention } from './secretaryCockpitTypes';

/**
 * Whether Needs attention starts open (MYK9-3074). Folded is the default (owner, MYK9-2968), but
 * work that is not a blocker (entries to review, payments due) is easy to miss behind a fold, so
 * the strip starts open when it holds any.
 *
 * The default is decided once per show, and only after the strip's sources have settled
 * (`settled`: held entries and the waitlist have loaded). Deciding from the current items on every
 * render would fold the strip over a sent waitlist offer when the last item clears; deciding on
 * the first non-empty items would latch before held entries and waitlist work finish loading.
 * Until then it is `null`, which reads as folded.
 */
export function useAttentionDefaultOpen(
  showId: string,
  settled: boolean,
  all: readonly SecretaryCockpitAttention[]
): boolean | null {
  const [latched, setLatched] = useState<{ showId: string; open: boolean } | null>(null);
  if (settled && latched?.showId !== showId) {
    setLatched({ showId, open: all.some(item => !namedWhenFolded(item)) });
  }
  return latched?.showId === showId ? latched.open : null;
}
