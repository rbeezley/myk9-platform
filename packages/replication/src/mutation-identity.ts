import type { PendingMutation } from './types';

/** How long a queue owner lookup waits for the live session before the persisted one answers. */
export const LIVE_OWNER_LOOKUP_DEADLINE_MS = 1500;

/**
 * Who owns the local queue: the auth identity lookups MutationManager stamps
 * onto and checks against queue entries. Kept apart from the queue and upload
 * machinery in MutationManager.
 */
export class MutationIdentity {
  constructor(
    private readonly getCurrentUserId: () => Promise<string | null>,
    private readonly getCachedUserId: () => string | null,
    private readonly getOwnerIsAnonymous: (authUserId: string) => boolean,
    private readonly getOwnerRingsideClaim: (authUserId: string) => string | undefined = () =>
      undefined
  ) {}

  /**
   * The current auth user id for comparing replica account stamps (MYK9-1133),
   * or null when it cannot be settled. The optional cached id (a synchronous
   * read of the persisted session) answers first: the live lookup refreshes an
   * expired token and, offline, retries that with backoff for tens of seconds,
   * which guarded IndexedDB reads must not wait on. The live lookup answers only
   * when nothing is persisted. For readers that branch on "unresolved" instead
   * of failing. Queue ownership uses `requireQueueOwnerUserId` (MYK9-1204).
   */
  async resolveCurrentUserId(): Promise<string | null> {
    const usable = (id: unknown): id is string => typeof id === 'string' && id.trim().length > 0;
    const cached = this.readCachedUserId();
    if (cached) return cached;
    try {
      const live = await this.getCurrentUserId();
      return usable(live) ? live : null;
    } catch {
      return null;
    }
  }

  async requireCurrentUserId(): Promise<string> {
    const authUserId = await this.getCurrentUserId();
    if (typeof authUserId !== 'string' || authUserId.trim().length === 0) {
      throw new Error('[MutationManager] Cannot operate without an authenticated user identity');
    }
    return authUserId;
  }

  /**
   * Owner for a NEW queue entry (MYK9-1204) and for every LOCAL queue read or
   * reconcile helper (MYK9-2337). Offline past jwt_expiry the
   * live lookup throws, which would refuse a ringside write (or, after its dirty
   * local write, strand it unqueued). A throw falls back to the persisted
   * account; the stamp is only a label, since upload still needs a live session
   * for that same id, so a different sign-in holds the entry. No persisted
   * account rethrows the live error.
   *
   * A live lookup that has not answered by the deadline is treated the same way
   * (MYK9-3602): on a hotspot with no uplink `navigator.onLine` stays true and an
   * expired token's refresh retries for tens of seconds, while the judge waits on
   * "Submitting...". A lookup that answers in time still decides.
   */
  async requireQueueOwnerUserId(): Promise<string> {
    // Offline, the live lookup can only fail, and only after its refresh retries
    // back off for tens of seconds: a judge must not wait on that to score.
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      const persisted = this.readCachedUserId();
      if (persisted) return persisted;
    }
    try {
      return await this.preferLiveUserId();
    } catch (liveError) {
      const cached = this.readCachedUserId();
      if (cached) return cached;
      throw liveError;
    }
  }

  /**
   * The live user id, or past the deadline the account that was persisted when the
   * lookup began. Never one that signed in during the wait: that would hand one
   * person's score to another. Nothing persisted: only the live lookup answers.
   */
  private async preferLiveUserId(): Promise<string> {
    const initiator = this.readCachedUserId();
    if (!initiator) return this.requireCurrentUserId();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const overdue = new Promise<string>(resolve => {
      timer = setTimeout(() => resolve(initiator), LIVE_OWNER_LOOKUP_DEADLINE_MS);
    });
    try {
      return await Promise.race([this.requireCurrentUserId(), overdue]);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Owner for an action that only changes this device's queue (Discard, MYK9-2609): the saved
   * account answers first, online or not. On a hotspot with no uplink `navigator.onLine` stays
   * true and the live lookup waits out a token refresh with backoff, which must not hold a local
   * action. The live lookup answers only when nothing is saved.
   */
  async requireLocalQueueOwnerUserId(): Promise<string> {
    return this.readCachedUserId() ?? this.requireQueueOwnerUserId();
  }

  /** The same-user guard for `requireLocalQueueOwnerUserId`. */
  async requireSameLocalQueueOwnerUserId(expectedAuthUserId: string): Promise<void> {
    if ((await this.requireLocalQueueOwnerUserId()) !== expectedAuthUserId) {
      throw new Error('[MutationManager] Authenticated user changed during queue operation');
    }
  }

  /** The anonymous-owner stamp for a new entry. A throwing reader means "not adoptable". */
  readOwnerIsAnonymous(authUserId: string): boolean {
    try {
      return this.getOwnerIsAnonymous(authUserId) === true;
    } catch {
      return false;
    }
  }

  /** The adoption stamps for a new queue entry (MYK9-1205, MYK9-2009). Any throwing reader means "not adoptable". */
  readAdoptionStamp(
    authUserId: string,
    showId: string | undefined
  ): Pick<PendingMutation, 'ownerIsAnonymous' | 'showId' | 'ringsideClaim'> {
    let ringsideClaim: string | undefined;
    try {
      ringsideClaim = this.getOwnerRingsideClaim(authUserId);
    } catch {
      ringsideClaim = undefined;
    }
    return {
      ownerIsAnonymous: this.readOwnerIsAnonymous(authUserId),
      ...(showId !== undefined && { showId }),
      ...(ringsideClaim !== undefined && { ringsideClaim }),
    };
  }

  /**
   * The persisted session's user id, or null. Never throws: a blocked storage
   * getter (browser privacy settings) must fall through to the live session,
   * which Supabase can still hold in memory.
   */
  private readCachedUserId(): string | null {
    try {
      const cached = this.getCachedUserId();
      return typeof cached === 'string' && cached.trim().length > 0 ? cached : null;
    } catch {
      return null;
    }
  }

  /**
   * The same-user guard for LOCAL queue work (reads, discard, reconcile), the
   * counterpart of `requireSameCurrentUserId` that resolves through the queue
   * owner fallback, so it holds offline past jwt_expiry (MYK9-2337). Upload keeps
   * `requireSameCurrentUserId` and a live session.
   */
  async requireSameQueueOwnerUserId(expectedAuthUserId: string): Promise<void> {
    if ((await this.requireQueueOwnerUserId()) !== expectedAuthUserId) {
      throw new Error('[MutationManager] Authenticated user changed during queue operation');
    }
  }

  async requireSameCurrentUserId(expectedAuthUserId: string): Promise<void> {
    if ((await this.requireCurrentUserId()) !== expectedAuthUserId) {
      throw new Error('[MutationManager] Authenticated user changed during queue operation');
    }
  }
}
