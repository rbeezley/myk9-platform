/**
 * MYK9-1473: dogs tied on score and time for a ribbon are placed by a coin flip the secretary
 * records. The flip is a server RPC (`set_class_tie_order`, show managers only) that judges it
 * against the scores and the recorded order as they are now; with no connection it waits in the
 * upload queue instead (MYK9-3163, `features/placements/queuedCoinFlips`). The tie groups
 * themselves are replicated data (`deriveClassTies`, coinFlipRows.ts).
 *
 * No React here, so the Results tab and its tests share it.
 */
import { isTransportFailure, markServerUnreachable } from '@/lib/serverReachability';
import { supabase } from '@/services/database/supabaseClient';
import { CLASS_TIE_RPC } from '@/services/replication/classTieRpc';
import { coinFlipRpcArgs, type CoinFlip } from '@/features/placements/queuedCoinFlips';

/**
 * Records the flip for each group, one `set_class_tie_order` call per group, in the order given.
 * The server re-ranks the class after every call, and a group it refuses (MK016) stops the rest:
 * the caller re-reads the ties afterwards either way. Returns the flips that never reached the
 * server (the connection failed), for the caller to queue; sending one twice is harmless.
 */
export async function recordCoinFlips(input: {
  classId: string;
  flips: readonly CoinFlip[];
}): Promise<CoinFlip[]> {
  for (const [index, flip] of input.flips.entries()) {
    const result = await supabase.rpc(CLASS_TIE_RPC, coinFlipRpcArgs(input.classId, flip));
    if (!result.error) continue;
    if (!isTransportFailure(result)) throw result.error;
    markServerUnreachable({ recoverWithoutListeners: true });
    return input.flips.slice(index);
  }
  return [];
}
