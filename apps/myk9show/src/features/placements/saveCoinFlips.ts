/**
 * MYK9-1473 / MYK9-3163: saving a coin flip. With a connection and nothing of the class waiting on
 * this device it goes straight to the server; otherwise it is queued behind what is waiting, so it
 * never reaches the server before the scores it was flipped on.
 */
import { isServerReachableNow } from '@/lib/serverReachability';
import { recordCoinFlips } from '@/features/show-map/classTiesMutations';
import { queueCoinFlips, readUnsentWritesBeforeFlip, type CoinFlip } from './queuedCoinFlips';

export type CoinFlipSaved = 'saved' | 'queued';

function sameOrder(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}

export async function saveCoinFlips(input: {
  showId: string;
  classId: string;
  flips: readonly CoinFlip[];
}): Promise<CoinFlipSaved> {
  // The dialog saves every group of the class; one left as recorded has nothing to send.
  const flips = input.flips.filter(flip => !sameOrder(flip.order, flip.expected));
  if (flips.length === 0) return 'saved';
  const offline =
    (typeof navigator !== 'undefined' && navigator.onLine === false) || !isServerReachableNow();
  const dependsOn = await readUnsentWritesBeforeFlip(input.classId);
  if (!offline && dependsOn.length === 0) {
    await recordCoinFlips({ classId: input.classId, flips });
    return 'saved';
  }
  await queueCoinFlips({ showId: input.showId, classId: input.classId, flips, dependsOn });
  return 'queued';
}
