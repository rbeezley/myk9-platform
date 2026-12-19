import { useState } from 'react';

import { opensStripByDefault } from './attentionKinds';
import type { SecretaryCockpitAttention } from './secretaryCockpitTypes';

/**
 * Whether Needs attention starts open (MYK9-3074). Folded is the default (owner, MYK9-2968), but
 * work that is not a blocker (entries to review, payments due) is easy to miss behind a fold, so
 * the strip opens when it holds any.
 *
 * It only ever latches OPEN, once per show, and never latches folded. A late arrival (held
 * entries, waitlist work, a read that recovers) therefore still opens the strip, nothing is hidden
 * behind a default decided too early, and the strip never folds over a sent waitlist offer when
 * the last item clears. Until latched it is `null`, which reads as folded.
 */
export function useAttentionDefaultOpen(
  showId: string,
  all: readonly SecretaryCockpitAttention[]
): boolean | null {
  const [openFor, setOpenFor] = useState<string | null>(null);
  if (openFor !== showId && all.some(opensStripByDefault)) setOpenFor(showId);
  return openFor === showId ? true : null;
}
