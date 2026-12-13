/**
 * The cadence mix of the API-level readers (MYK9-3027).
 *
 * A device with a working live connection polls every 3 to 5 minutes (MYK9-1305);
 * one without polls every 60 s. Running every reader at 60 s puts about four times
 * the steady read load of a connected crowd on the database, so the rehearsal runs
 * a configurable share of readers on the connected cadence and the rest at 60 s.
 *
 * DEFAULT: 80% connected. This is a judgment, not a measurement. On show day most
 * phones are in an exhibitor's hand with the screen on, on venue wifi or cell, and
 * hold a live connection; the rest are backgrounded or locked (the OS drops the
 * socket), on a poor connection, or have not rejoined yet after a drop. Replace
 * this with the share of real devices holding a SUBSCRIBED channel once the health
 * dashboard measures it. 0 is the all-60 s worst case, and 100 is the all-connected
 * best case. Evidence and the step summary always name the mix in force, so two
 * runs are never compared across different mixes.
 */
export const DEFAULT_SUBSCRIBED_PERCENT = 80;

export interface VirtualUserCadenceMix {
  /** The configured share of readers on the 3 to 5 minute cadence, 0 to 100. */
  readonly configuredSubscribedPercent: number;
  /** Readers on the 3 to 5 minute (connected) cadence. */
  readonly subscribedReaders: number;
  /** Readers on the 60 s (no live connection) cadence. */
  readonly sixtySecondReaders: number;
}

/**
 * Reads the share from the environment. `LOAD_TEST_SUBSCRIBED_PERCENT` wins; the
 * older `LOAD_TEST_SUBSCRIBED_CADENCE=true` (every reader connected) still means
 * 100. Unset means the default. A value that is not a whole number from 0 to 100
 * throws: a typo must not silently run a different mix than the operator named.
 */
export function subscribedPercentFromEnv(env: NodeJS.ProcessEnv): number {
  const raw = env.LOAD_TEST_SUBSCRIBED_PERCENT?.trim();
  if (raw) {
    if (!/^\d{1,3}$/.test(raw) || Number(raw) > 100) {
      throw new Error(
        `LOAD_TEST_SUBSCRIBED_PERCENT must be a whole number from 0 to 100, got "${raw}".`
      );
    }
    return Number(raw);
  }
  if (env.LOAD_TEST_SUBSCRIBED_CADENCE === 'true') return 100;
  return DEFAULT_SUBSCRIBED_PERCENT;
}

/**
 * Whether the reader at this position is on the connected cadence. Evenly spread
 * over the positions (not random), so the same configuration always assigns the
 * same readers. Callers pass the reader's index WITHIN its shard, never the global
 * sequence: shards take `sequence % shardCount`, so a global spread at 50% would put
 * every connected reader on the odd shards and every 60 s reader on the even ones,
 * loading half the runners and distorting generator health. `offset` (the shard's
 * first sequence) staggers where each shard's rounding falls.
 */
export function isSubscribedReader(index: number, percent: number, offset = 0): boolean {
  const position = index + offset;
  return Math.floor(((position + 1) * percent) / 100) > Math.floor((position * percent) / 100);
}

export function describeCadenceMix(mix: VirtualUserCadenceMix | undefined): string {
  if (!mix) return 'unknown (not recorded; older runs may have used any cadence)';
  return `${mix.configuredSubscribedPercent}% connected (3 to 5 min): ${mix.subscribedReaders} readers connected / ${mix.sixtySecondReaders} readers at 60 s`;
}
