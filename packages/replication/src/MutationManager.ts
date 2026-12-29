/**
 * MutationManager - Shared Offline Mutation Queue Management
 *
 * Ported from apps/myk9q/src/services/replication/MutationManager.ts
 * with dependency injection for SupabaseClient, Logger, and DatabaseManager.
 *
 * Responsibilities:
 * - Queue pending mutations for offline-first operation
 * - Upload pending mutations to server with retry logic
 * - Topological sorting for dependency ordering (Kahn's algorithm)
 * - Exponential backoff for transient failures
 * - User notification of sync failures via CustomEvent
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Logger } from './dependencies';
import { noopLogger } from './dependencies';
import { getMutationQueueCapacity } from './mutation-queue-capacity';
import { MutationQueueStore } from './MutationQueueStore';
import { MutationIdentity, QueueOwnerChangedError } from './mutation-identity';
import { abortableWait } from './abortable';
import { abortReason } from './mutation-utils';
import { createNoticeHold, type NoticeHold } from './core/noticeHold';
import type { DiscardResult } from './mutation-retry-commit';
import { MutationUploadRunner } from './MutationUploadRunner';
import { DiscardRevertRegistry } from './mutation-discard-revert';
import { RowRefetchRegistry } from './mutation-row-refetch';
import {
  adoptHeldMutationsInStore,
  findAdoptableHeldMutations,
  type AdoptHeldMutationsOptions,
} from './mutation-adopt';
import { OwnerTransferRegistry } from './mutation-owner-transfer';
import { WrittenFieldOverlayRegistry } from './mutation-written-overlay';
import { InFlightWriteRegistry, type InFlightWriteContext } from './inflight-written-base';
import { type PendingMutation, type ReplicationConflictSnapshot, type SyncResult } from './types';
import type { MutationManagerOptions, MutationUploadAuthContext } from './mutation-manager-options';
export type { MutationManagerOptions, MutationUploadAuthContext } from './mutation-manager-options';

/**
 * MutationManager - handles all mutation queue concerns
 *
 * Uses dependency injection for SupabaseClient and Logger to support
 * both myK9Q and myK9Show without global imports.
 */
export class MutationManager {
  private logger: Logger;
  private queueStore: MutationQueueStore;
  private uploadRunner: MutationUploadRunner;
  /** The upload pass in flight, so overlapping requests join it instead of racing it. */
  private uploadInFlight: Promise<SyncResult[]> | null = null;
  private overlapFollowUpPending = false;
  /** Bumped by destroy() so a deferred overlap follow-up cannot fire on a disposed manager. */
  private overlapFollowUpEpoch = 0;
  /** Signal the in-flight upload started with, so a new call can tell it is winding down. */
  private uploadInFlightSignal: AbortSignal | undefined;
  private readonly identity: MutationIdentity;
  private readonly getCurrentUploadContext: () => Promise<MutationUploadAuthContext | null>;
  private readonly acquireQueueMutationLock: (() => () => void) | undefined;
  private readonly acquireQueueMutationLockAsync: (() => Promise<() => void>) | undefined;
  /** Per-table hooks: re-fetch on a stale OCC token (MYK9-771), revert on Discard (MYK9-1076). */
  readonly rowRefetchers: RowRefetchRegistry;
  readonly discardReverters: DiscardRevertRegistry;
  /** Per-table replica-row ownership transfer for adoption (MYK9-1205). */
  readonly ownerTransfers = new OwnerTransferRegistry();
  /** Per-table map from a written server payload to local fields, for the ack-time base (MYK9-1220). */
  readonly writtenOverlays = new WrittenFieldOverlayRegistry();
  /** Sent writes whose acknowledgement is not applied yet (MYK9-1221). */
  private readonly inFlightWrites = new InFlightWriteRegistry();

  constructor(supabaseClient: SupabaseClient, options: MutationManagerOptions = {}) {
    if (!supabaseClient) throw new Error('[MutationManager] Supabase client is required');
    this.logger = options.logger ?? noopLogger;
    this.identity = new MutationIdentity(
      options.getCurrentUserId ?? (async () => null),
      options.getCachedUserId ?? (() => null),
      options.getOwnerIsAnonymous ?? (() => false),
      options.getOwnerRingsideClaim
    );
    this.getCurrentUploadContext = options.getCurrentUploadContext ?? (async () => null);
    this.acquireQueueMutationLock = options.acquireQueueMutationLock;
    this.acquireQueueMutationLockAsync = options.acquireQueueMutationLockAsync;
    this.discardReverters = new DiscardRevertRegistry(this.logger);
    this.queueStore = new MutationQueueStore(this.logger, this.discardReverters);
    this.rowRefetchers = new RowRefetchRegistry(this.logger, work =>
      this.uploadRunner.runExclusive(work)
    );
    this.uploadRunner = new MutationUploadRunner(
      this.logger,
      options.maxRetries ?? 3,
      options.retryBackoffBase ?? 1000,
      options.maxOccAttempts ?? 50,
      this.queueStore,
      () => this.requireCurrentUploadContext(),
      (tableName, rowId) => this.rowRefetchers.request(tableName, rowId),
      this.writtenOverlays,
      this.inFlightWrites,
      options.checkConnectivity,
      () => this.uploadPendingMutations()
    );
  }

  getInFlightWrites(tableName: string, rowId: string): InFlightWriteContext {
    return {
      mutations: this.inFlightWrites.forRow(tableName, rowId),
      overlay: this.writtenOverlays.get(tableName),
    };
  }

  /**
   * The current auth user id for comparing replica account stamps (MYK9-1133),
   * or null when it cannot be settled; see MutationIdentity.
   */
  resolveCurrentUserId(): Promise<string | null> {
    return this.identity.resolveCurrentUserId();
  }

  private requireCurrentUserId(): Promise<string> {
    return this.identity.requireCurrentUserId();
  }

  /** Same-user guard for local queue work (MYK9-2337); see MutationIdentity. */
  private requireSameQueueOwnerUserId(expected: string): Promise<void> {
    return this.identity.requireSameQueueOwnerUserId(expected);
  }

  /** Owner stamp for a NEW queue entry (MYK9-1204); see MutationIdentity. */
  private requireQueueOwnerUserId(): Promise<string> {
    return this.identity.requireQueueOwnerUserId();
  }

  private requireSameCurrentUserId(expectedAuthUserId: string): Promise<void> {
    return this.identity.requireSameCurrentUserId(expectedAuthUserId);
  }

  private async requireCurrentUploadContext(): Promise<MutationUploadAuthContext> {
    const context = await this.getCurrentUploadContext();
    if (
      !context ||
      typeof context.authUserId !== 'string' ||
      context.authUserId.trim().length === 0 ||
      !context.supabaseClient
    ) {
      throw new Error('[MutationManager] Cannot upload without a bound authenticated session');
    }
    return context;
  }

  // ========================================
  // MUTATION QUEUEING
  // ========================================

  /**
   * Queue a mutation for later upload
   *
   * Includes overflow protection: throws if queue exceeds QUEUE_MAX_SIZE,
   * warns at QUEUE_WARNING_THRESHOLD.
   *
   * @param tableName - Target Supabase table
   * @param operation - INSERT, UPDATE, or DELETE
   * @param rowId - Primary key of the affected row
   * @param data - Mutation payload
   * @param dependsOn - Optional array of mutation IDs this depends on
   * @param scheduleUploadNow - When false, the mutation is persisted but the
   *   auto-upload is NOT scheduled; the caller must call requestUpload() after
   *   it has finished any dependent local write. Prevents an online upload from
   *   flushing (and deleting) the mutation before the caller marks its cache row
   *   dirty — which would strand the row as pending forever.
   * @returns The generated mutation ID
   */
  async queueMutation(
    tableName: string,
    operation: PendingMutation['operation'],
    rowId: string,
    data: Record<string, unknown>,
    dependsOn?: string[],
    serverVersion?: number,
    rpc?: PendingMutation['rpc'],
    scheduleUploadNow = true,
    rowRevision?: number,
    showId?: string
  ): Promise<string> {
    const releaseQueueLock = this.acquireQueueMutationLock?.();
    try {
      const authUserId = await this.requireQueueOwnerUserId();
      await this.assertQueueCapacity();

      const id = await this.queueStore.queueMutation(
        tableName,
        operation,
        rowId,
        data,
        authUserId,
        dependsOn,
        serverVersion,
        rpc,
        rowRevision,
        this.identity.readAdoptionStamp(authUserId, showId)
      );
      await this.announceQueued();

      // Auto-upload: schedule immediate flush to server — unless the caller is
      // deferring it until after a dependent local write (see scheduleUploadNow).
      if (scheduleUploadNow) {
        this.scheduleUpload();
      }

      return id;
    } finally {
      releaseQueueLock?.();
    }
  }

  /** Throws on queue overflow, warns near it. */
  private async assertQueueCapacity(): Promise<void> {
    const pendingCount = await this.getPendingCount();
    const capacity = getMutationQueueCapacity(pendingCount);
    if (capacity === 'overflow') {
      this.logger.error(`[MutationManager] Queue overflow: ${pendingCount} pending mutations`);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('replication:queue-overflow', {
            detail: { count: pendingCount },
          })
        );
      }
      throw new Error(`Mutation queue overflow: ${pendingCount} pending`);
    }
    if (capacity === 'warning') {
      this.logger.warn(`[MutationManager] Queue warning: ${pendingCount} pending mutations`);
    }
  }

  /**
   * Build a queue record for a caller that commits it in the SAME IndexedDB
   * transaction as its dirty row write (MYK9-1471). Runs the owner and capacity
   * checks and allocates the id (the sequence number is taken inside the
   * transaction, so it follows commit order); writes nothing, so call it
   * before opening the transaction. Then call {@link announceQueued} once the
   * transaction has committed.
   */
  /**
   * MYK9-2479: queue a write for the account the caller captured, and only that one. Under the
   * write lock, the saved sign-in is read synchronously (never the live session); if none is saved
   * or it is another account, nothing is written and `QueueOwnerChangedError` is thrown.
   * MYK9-2481: `dependsOn` holds it behind other queued writes (a late entry's own insert).
   */
  async queueMutationAsOwner(
    expectedAuthUserId: string,
    input: Pick<
      PendingMutation,
      'tableName' | 'operation' | 'rowId' | 'data' | 'rpc' | 'showId' | 'dependsOn'
    >
  ): Promise<string> {
    const release = await this.acquireMutationWriteLock();
    try {
      const owner = this.identity.readPersistedOwner();
      if (owner === null || owner !== expectedAuthUserId) throw new QueueOwnerChangedError();
      await this.assertQueueCapacity();
      const { tableName, operation, rowId, data, rpc, showId, dependsOn } = input;
      const id = await this.queueStore.queueMutation(
        tableName,
        operation,
        rowId,
        data,
        owner,
        dependsOn && dependsOn.length > 0 ? dependsOn : undefined,
        undefined,
        rpc,
        undefined,
        this.identity.readAdoptionStamp(owner, showId)
      );
      await this.announceQueued();
      return id;
    } finally {
      release?.();
    }
  }

  /** MYK9-2479: the saved sign-in's account, read synchronously; null when none is saved. */
  readPersistedOwner(): string | null {
    return this.identity.readPersistedOwner();
  }

  async prepareMutation(
    tableName: string,
    operation: PendingMutation['operation'],
    rowId: string,
    data: Record<string, unknown>,
    dependsOn?: string[],
    rpc?: PendingMutation['rpc'],
    showId?: string
  ): Promise<PendingMutation> {
    const authUserId = await this.requireQueueOwnerUserId();
    await this.assertQueueCapacity();
    return this.queueStore.buildMutation(
      tableName,
      operation,
      rowId,
      data,
      authUserId,
      dependsOn,
      undefined,
      rpc,
      undefined,
      this.identity.readAdoptionStamp(authUserId, showId),
      false
    );
  }

  /** The sequence counter of the queue, for a transaction that numbers its own mutation. */
  readonly sequencer = {
    key: MutationQueueStore.SEQUENCE_METADATA_KEY,
    next: (persisted: number | undefined) => this.queueStore.reserveSequence(persisted),
  };

  /**
   * Announce a committed queue write. The event lets pending-count UIs update
   * immediately; offline no upload-complete event can fire, so without it the
   * "N waiting to sync" signal would lag by the poll interval.
   */
  async announceQueued(): Promise<void> {
    await this.queuedNotices.notify();
  }

  /** The `replication:mutation-queued` event, held during a bulk write (MYK9-3727). */
  readonly queuedNotices: NoticeHold = createNoticeHold(() => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('replication:mutation-queued', { detail: {} }));
    }
  });

  /** Acquire the app-level write slot for a local-write/queue pair. */
  async acquireMutationWriteLock(): Promise<(() => void) | undefined> {
    if (this.acquireQueueMutationLockAsync) return this.acquireQueueMutationLockAsync();
    return this.acquireQueueMutationLock?.();
  }

  /**
   * Public trigger for a debounced upload. Used by callers that queued a
   * mutation with `scheduleUploadNow: false` and have now finished the dependent
   * local write (e.g. marking the cache row dirty), so it is safe to flush.
   */
  requestUpload(): void {
    this.scheduleUpload();
  }

  async getPendingCount(): Promise<number> {
    return this.queueStore.getPendingCount();
  }

  /**
   * Re-own anonymous-owned pending ringside scores for one show to the current
   * (anonymous) session, then upload. Narrow rules: see mutation-adopt.ts.
   * `toAuthUserId` must be the live session, so a stale caller adopts nothing.
   */
  async adoptHeldMutations(options: AdoptHeldMutationsOptions): Promise<number> {
    await this.requireSameCurrentUserId(options.toAuthUserId);
    // Under the upload lock: a pass must not read rows mid-rewrite. The session
    // can change while this waits for the lock, so the identity is checked again
    // INSIDE it, immediately before ownership is rewritten.
    const { adopted, conflicts } = await this.uploadRunner.runExclusive(async () => {
      await this.requireSameCurrentUserId(options.toAuthUserId);
      return this.adoptUnderLock(options);
    });
    if (adopted === 0) return 0;
    // Conflicted rows were invisible to this owner when the auth-time scan ran:
    // re-dispatch them through the same event so the existing resolver appears,
    // offline too (INTENT: a conflict must be resolvable where the score was taken).
    if (typeof window !== 'undefined') {
      for (const snapshot of conflicts) {
        window.dispatchEvent(new CustomEvent('replication:conflict', { detail: snapshot }));
      }
    }
    await this.announceQueued();
    this.scheduleUpload();
    return adopted;
  }

  /**
   * Replica rows first, then the queue. A crash or failure between the two leaves
   * rows the new owner can see while their mutations stay held: nothing uploads,
   * the score is still shown, and a retry converges because both steps are
   * idempotent (a row already moved is no longer the dead owner's; the queue step
   * re-checks each mutation). The other order could let a mutation upload while
   * its row stayed invisible to its owner.
   */
  private async adoptUnderLock(
    options: AdoptHeldMutationsOptions
  ): Promise<{ adopted: number; conflicts: ReplicationConflictSnapshot[] }> {
    const targets = await findAdoptableHeldMutations(options);
    const byTableAndOwner = new Map<string, { table: string; from: string; ids: string[] }>();
    for (const mutation of targets) {
      const from = mutation.authUserId as string;
      const key = `${mutation.tableName}\u0000${from}`;
      const group = byTableAndOwner.get(key) ?? { table: mutation.tableName, from, ids: [] };
      group.ids.push(mutation.rowId);
      byTableAndOwner.set(key, group);
    }
    const conflicts: ReplicationConflictSnapshot[] = [];
    for (const { table, from, ids } of byTableAndOwner.values()) {
      const transfer = this.ownerTransfers.get(table);
      if (transfer && from !== options.toAuthUserId)
        conflicts.push(...(await transfer(ids, from, options.toAuthUserId)));
    }
    const adopted = await adoptHeldMutationsInStore(options, new Set(targets.map(m => m.id)));
    return { adopted, conflicts };
  }

  /**
   * The queue owner for LOCAL work, settled before an IndexedDB transaction that must not await
   * anything else (the atomic conflict choice, MYK9-2357). Answers offline past sign-in expiry.
   */
  resolveLocalQueueOwner(): Promise<string> {
    return this.requireQueueOwnerUserId();
  }

  /** This user's queued mutations for one row, or (ForTable, MYK9-762) a whole table. */
  async getPendingMutationsForRow(tableName: string, rowId: string): Promise<PendingMutation[]> {
    return this.readAsCurrentUser(id =>
      this.queueStore.getPendingMutationsForRow(tableName, rowId, id)
    );
  }

  async getPendingMutationsForTable(tableName: string): Promise<PendingMutation[]> {
    return this.readAsCurrentUser(id => this.queueStore.getPendingMutationsForTable(tableName, id));
  }

  /** An owner-scoped LOCAL queue read (works offline past JWT expiry, MYK9-2337), refused if the signed-in user changed during it. */
  private async readAsCurrentUser<R>(read: (authUserId: string) => Promise<R>): Promise<R> {
    const authUserId = await this.requireQueueOwnerUserId();
    const result = await read(authUserId);
    await this.requireSameQueueOwnerUserId(authUserId);
    return result;
  }

  // ========================================
  // FAILED MUTATION MANAGEMENT
  // ========================================

  /** This user's permanently failed mutations (retries exhausted or non-retryable); kept until retried or discarded. */
  async getFailedMutations(): Promise<PendingMutation[]> {
    return this.readAsCurrentUser(id => this.queueStore.getFailedMutations(id));
  }

  /** Every account's failed mutations on this device, as a bare count (the delete guard). */
  async getDeviceFailedCount(): Promise<number> {
    return this.queueStore.getDeviceFailedCount();
  }

  /**
   * Re-queue a failed mutation for upload (e.g. after the user re-authenticates
   * or a secretary fixes the underlying permission problem). Resets the retry
   * counter so the mutation gets a full set of attempts.
   */
  async retryFailedMutation(mutationId: string, signal?: AbortSignal): Promise<void> {
    // MYK9-2609: an aborted retry stops waiting on the sign-in lookup and never requeues.
    if (signal?.aborted) throw abortReason(signal);
    const authUserId = await abortableWait(this.requireCurrentUserId(), signal);
    const failed = await this.queueStore.retryFailedMutation(
      mutationId,
      authUserId,
      () => abortableWait(this.requireSameCurrentUserId(authUserId), signal),
      signal
    );
    if (!failed) return;
    this.scheduleUpload();
  }

  /**
   * Permanently discard a failed mutation after user review. Local work only, so it
   * resolves through the queue owner and holds offline past sign-in expiry (MYK9-2359).
   * @returns `queued` when a Try again had already put it back in the upload queue (it will still
   * be sent), `gone` when there was nothing of this user's to remove.
   */
  async discardFailedMutation(mutationId: string): Promise<DiscardResult> {
    const authUserId = await this.requireQueueOwnerUserId();
    const discarded = await this.queueStore.discardFailedMutation(mutationId, authUserId, () =>
      this.requireSameQueueOwnerUserId(authUserId)
    );
    if (discarded === 'discarded') {
      this.logger.log(`[MutationManager] Discarded failed mutation ${mutationId}`);
      this.scheduleUpload(); // MYK9-3109: what waited on it can be sent now.
    }
    return discarded;
  }

  /**
   * Discard all queued mutations for a specific row.
   *
   * Call this when the user chooses "Take theirs" in the conflict resolution UI —
   * otherwise the old local value re-uploads on the next sync cycle and silently
   * overwrites the remote version the user just accepted.
   */
  async discardPendingMutationsForRow(tableName: string, rowId: string): Promise<void> {
    const authUserId = await this.requireQueueOwnerUserId();
    await this.queueStore.discardPendingMutationsForRow(tableName, rowId, authUserId, () =>
      this.requireSameQueueOwnerUserId(authUserId)
    );
  }

  /**
   * Update the OCC serverVersion on all pending mutations for a row.
   *
   * Call this after the user chooses "Keep mine" so that the next upload uses
   * the conflict-snapshot's remoteServerVersion as the WHERE precondition.
   * Without this, the re-upload still carries the stale snapshot version and
   * is immediately rejected again, causing an infinite conflict loop.
   */
  async updateMutationServerVersions(
    tableName: string,
    rowId: string,
    newServerVersion: number
  ): Promise<void> {
    const authUserId = await this.requireQueueOwnerUserId();
    await this.queueStore.updateMutationServerVersions(
      tableName,
      rowId,
      newServerVersion,
      authUserId,
      () => this.requireSameQueueOwnerUserId(authUserId)
    );
  }

  /**
   * Reconcile the QUEUED mutations for a row after a non-conflicting dirty
   * sync-down advanced the row's OCC token (syncReplicatedTable → reconcileDirtyRow).
   *
   * This is what actually stops the stale-token storm: the upload reads
   * `mutation.serverVersion` / `mutation.data` from the queued snapshot, NOT the
   * IndexedDB replicated row — so reconciling only the row leaves the queued
   * mutation uploading the stale token forever. Per UPDATE mutation on the row:
   *
   *  - **RPC delta mutation** (`mutation.rpc` set): advance `serverVersion`
   *    forward-only. The payload is the touched-field delta (`rpc.fields`), which
   *    never clobbers server-changed untouched fields, so the token advance alone
   *    is correct. This is the ringside incident path.
   *  - **Full-row direct UPDATE** (no `rpc`): the upload sends the entire
   *    `mutation.data`, so advancing the token without refreshing the payload would
   *    regress server-changed untouched fields (silent clobber). Only advance — and
   *    replace `data` with `rebuiltData` — when the caller supplied a rebuilt
   *    payload (from the reconciled row). Keys recorded as deliberate when the
   *    mutation was queued and omitted by the rebuild are retained; adapters use
   *    that omission to distinguish explicit intent from server-owned values.
   *    For legacy mutations without recorded keys, the table adapter can name
   *    omitted keys that must remain server-wins. With no rebuild available the
   *    mutation is LEFT UNTOUCHED (stays throttled by the #961 backoff) rather than
   *    clobber.
   *
   * INSERT/DELETE carry no OCC token and are ignored.
   */
  async reconcilePendingMutationsForRow(
    tableName: string,
    rowId: string,
    newServerVersion: number,
    rebuiltData?: Record<string, unknown>,
    legacyOmittedKeysServerWins?: readonly string[]
  ): Promise<void> {
    const authUserId = await this.requireQueueOwnerUserId();
    await this.queueStore.reconcilePendingMutationsForRow(
      tableName,
      rowId,
      newServerVersion,
      authUserId,
      rebuiltData,
      legacyOmittedKeysServerWins,
      () => this.requireSameQueueOwnerUserId(authUserId)
    );
  }

  /**
   * Send a row's queued writes now (MYK9-1993), after a person chose to keep them ("Keep my
   * change"). While the conflict was open every pass held them back, and the OCC rejection
   * that found it left a retry wait, so nothing was due to send them before the next poll
   * (3 to 5 minutes). Clears the row's retry wait and runs one upload pass. Offline it only
   * clears the wait: the queue sends on reconnect as it always does.
   */
  async sendRowNow(tableName: string, rowId: string): Promise<SyncResult[]> {
    // Clearing the wait is local; the upload pass below stays on a live session.
    const authUserId = await this.requireQueueOwnerUserId();
    await this.queueStore.clearRetryWaitForRow(tableName, rowId, authUserId);
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return [];
    return this.uploadPendingMutations();
  }

  /** Stop this row's queued UPDATEs carrying `fields` the server won (MYK9-2010). */
  async dropQueuedFieldsForRow(
    tableName: string,
    rowId: string,
    fields: readonly string[]
  ): Promise<void> {
    const authUserId = await this.requireQueueOwnerUserId();
    await this.queueStore.dropQueuedFieldsForRow(tableName, rowId, fields, authUserId);
  }

  // ========================================
  // MUTATION UPLOAD
  // ========================================

  private scheduleUpload(): void {
    this.uploadRunner.scheduleUpload(() => this.uploadPendingMutations());
  }

  private requestOverlappingUpload(): void {
    if (this.uploadRunner.noteOverlappingUpload()) return;
    // The runner pass has not started (waiting on the cross-tab lock) or just
    // ended. Record the overlap once and follow up when the tracked upload
    // settles, rather than polling the lock.
    if (this.overlapFollowUpPending) return;
    const tracked = this.uploadInFlight;
    if (!tracked) {
      this.scheduleUpload();
      return;
    }
    this.overlapFollowUpPending = true;
    const epoch = this.overlapFollowUpEpoch;
    void tracked
      .catch(() => undefined)
      .then(() => {
        if (epoch !== this.overlapFollowUpEpoch) return;
        this.overlapFollowUpPending = false;
        this.scheduleUpload();
      });
  }

  /**
   * Upload pending mutations (offline changes) to server.
   *
   * Serialized ACROSS TABS via the Web Locks API: two tabs uploading the same
   * queue can double-apply a mutation or, worse, re-insert one that the other
   * tab already uploaded and deleted (a zombie stuck in OCC backoff — audit M1).
   * The per-tab `isUploading` guard still prevents re-entrancy within a tab, and
   * we fall back to it alone when Web Locks is unavailable (older engines, tests).
   */
  async uploadPendingMutations(options: { signal?: AbortSignal } = {}): Promise<SyncResult[]> {
    const { signal } = options;
    // Cancelled before it began: nothing to do, queue untouched.
    if (signal?.aborted) return [];

    // An aborted upload is winding down (its request is being released). A new
    // call must not join it or be told "already running": wait for it to settle,
    // then start fresh so it sends whatever is still pending.
    while (this.uploadInFlight && this.uploadInFlightSignal?.aborted) {
      const winding = this.uploadInFlight;
      await winding.catch(() => undefined);
      if (this.uploadInFlight === winding) {
        this.uploadInFlight = null;
        this.uploadInFlightSignal = undefined;
      }
      if (signal?.aborted) return [];
    }

    if (this.uploadInFlight) {
      // Preserve the runner's queued-while-running signal. Returning the
      // in-flight result here used to strand mutations queued by an auto-upload
      // callback because the runner never saw the overlapping request.
      this.requestOverlappingUpload();
      return [];
    }

    const upload = this.uploadRunner.uploadPendingMutations(signal);
    this.uploadInFlight = upload;
    this.uploadInFlightSignal = signal;
    try {
      return await upload;
    } finally {
      if (this.uploadInFlight === upload) {
        this.uploadInFlight = null;
        this.uploadInFlightSignal = undefined;
      }
    }
  }

  // ========================================
  // CLEANUP
  // ========================================

  /**
   * Clear pending and failed mutations owned by the current user.
   * Foreign and legacy-unowned work remains held for its owner or migration.
   */
  async clearAllMutations(): Promise<void> {
    try {
      const authUserId = await this.requireCurrentUserId();
      await this.queueStore.clearMutationsForOwner(authUserId, () =>
        this.requireSameCurrentUserId(authUserId)
      );

      this.logger.log('[MutationManager] Cleared mutations owned by the active user');
    } catch (error) {
      this.logger.error('[MutationManager] Failed to clear mutations:', error);
    }
  }

  /**
   * Clean up resources (timers)
   *
   * Call when disposing of the MutationManager instance.
   */
  destroy(): void {
    this.overlapFollowUpEpoch++;
    this.overlapFollowUpPending = false;
    this.uploadRunner.destroy();
    this.logger.log('[MutationManager] Destroyed');
  }
}
