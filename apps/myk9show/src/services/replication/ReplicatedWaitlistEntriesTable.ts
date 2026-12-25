/**
 * ReplicatedWaitlistEntriesTable - Offline-first waitlist data replication for myK9Show
 *
 * Manages waitlist entry data with offline support using @myk9/replication.
 *
 * Conflict Resolution:
 * - Server-authoritative: Waitlist positions and offers are managed server-side,
 *   so the server is always the source of truth.
 *
 * Sync Strategy:
 * - Incremental sync (waitlist_entries has updated_at column)
 */

import { asBackgroundRead } from '@/services/database/requestScheduler/backgroundRead';
import {
  ReplicatedTable,
  syncReplicatedTable,
  parseUpdatedAtMs,
  REPLICATION_INCREMENTAL_BUFFER_MS,
  type SyncReplicatedTableAdapter,
  type SyncResult,
  type SyncOptions,
} from '@myk9/replication';
import { logger } from '@myk9/core';
import { fetchKeysetPages } from './keysetPager';
import { supabase } from '@/services/database/supabaseClient';
import { getSyncErrorMessage, isAbortSyncError } from './syncErrorUtils';
import { verifyWaitlistEntriesGone } from './waitlistScopeProof';

/**
 * Database row type for waitlist_entries table
 */
interface WaitlistEntryRow {
  id: string;
  class_id: string;
  dog_id: string;
  exhibitor_id: string | null;
  handler_id: string | null;
  position: number;
  status: string | null;
  joined_via: string | null;
  offered_at: string | null;
  offer_expires_at: string | null;
  promoted_entry_id?: string | null;
  /** MYK9-1988: on an expired offer, the offer that refilled its spot. */
  refilled_by_offer_id?: string | null;
  created_at: string | null;
  updated_at: string | null;
}

/**
 * App-level WaitlistEntry type with camelCase fields and sync metadata
 */
export interface ReplicatedWaitlistEntry {
  id: string;
  classId: string;
  dogId: string;
  exhibitorId?: string | undefined;
  handlerId?: string | undefined;
  position: number;
  status: string; // 'waiting' | 'offered' | 'accepted' | 'expired' | 'declined' | 'withdrawn'
  joinedVia?: 'online' | 'mail_in' | undefined;
  offeredAt?: string | undefined;
  offerExpiresAt?: string | undefined;
  /** The pending-payment entry an offer created (MYK9-1001: its payment state). */
  promotedEntryId?: string | undefined;
  /**
   * On an expired offer, the offer that refilled its spot (MYK9-1988), set by the server when
   * that offer is made. Unset: the spot has not been offered again. It may name a row that has
   * since been deleted.
   */
  refilledByOfferId?: string | undefined;
  createdAt?: string | undefined;
  updatedAt?: string | undefined;
  // Sync metadata
  _version?: number | undefined;
  _lastModified?: Date | undefined;
  _lastModifiedBy?: string | undefined;
  _syncStatus?: 'synced' | 'pending' | 'error' | 'conflict' | undefined;
  _localOnly?: boolean | undefined;
}

/**
 * Convert database row to app WaitlistEntry type
 */
export function rowToWaitlistEntry(row: WaitlistEntryRow): ReplicatedWaitlistEntry {
  return {
    id: String(row.id),
    classId: String(row.class_id),
    dogId: String(row.dog_id),
    exhibitorId: row.exhibitor_id ? String(row.exhibitor_id) : undefined,
    handlerId: row.handler_id ? String(row.handler_id) : undefined,
    position: row.position,
    status: row.status ?? 'waiting',
    joinedVia: row.joined_via === 'mail_in' ? 'mail_in' : 'online',
    offeredAt: row.offered_at ?? undefined,
    offerExpiresAt: row.offer_expires_at ?? undefined,
    promotedEntryId: row.promoted_entry_id ?? undefined,
    refilledByOfferId: row.refilled_by_offer_id ?? undefined,
    createdAt: row.created_at ?? undefined,
    updatedAt: row.updated_at ?? undefined,
  };
}

export class ReplicatedWaitlistEntriesTable extends ReplicatedTable<ReplicatedWaitlistEntry> {
  /** Rows are kept per signed-in account: another account's cache is invisible (MYK9-1133). */
  override usesAccountOwnedRows(): boolean {
    return true;
  }

  constructor() {
    super('waitlist_entries', { logger });
  }

  /**
   * Sync waitlist entries from Supabase.
   * Incremental sync using updated_at column.
   */
  async sync(_syncScopeId?: string, options?: Partial<SyncOptions>): Promise<SyncResult> {
    logger.log(`[${this.getTableName()}] Starting sync`);

    const adapter: SyncReplicatedTableAdapter<WaitlistEntryRow, ReplicatedWaitlistEntry> = {
      // Coverage self-heal (MYK9-660). An incremental sync only asks for rows
      // whose updated_at is past the watermark, so rows that become visible
      // because RLS widened (club admins reading their show's waitlist) are
      // never fetched: their updated_at predates the watermark. When the
      // server reports more rows than the replica holds, the engine forces a
      // full sync. Same mechanism as classes, trials and entries.
      getRemoteRowCount: async () => {
        try {
          const { count, error } = await asBackgroundRead(
            supabase.from('waitlist_entries').select('id', { count: 'exact', head: true })
          );

          if (error) {
            logger.warn(
              `[${this.getTableName()}] Waitlist coverage count unavailable; continuing sync`,
              'replication',
              { message: error.message }
            );
            return undefined;
          }

          return count ?? 0;
        } catch (error) {
          logger.warn(
            `[${this.getTableName()}] Waitlist coverage count unavailable; continuing sync`,
            'replication',
            { message: error instanceof Error ? error.message : String(error) }
          );
          return undefined;
        }
      },
      fetchRemoteRows: async ({ since, signal }) => {
        return (await fetchKeysetPages({
          background: true,
          base: () => supabase.from('waitlist_entries').select('*'),
          since,
          signal,
        })) as unknown as WaitlistEntryRow[];
      },
      getRemoteId: remote => String(remote.id),
      getRemoteUpdatedAt: remote => parseUpdatedAtMs(remote.updated_at),
      toLocalRow: rowToWaitlistEntry,
      resolveConflict: (_local, remote) => remote,
      // Waitlist rows are HARD-deleted (secretary Remove, exhibitor Withdraw)
      // and an incremental fetch can never see a deletion, so a removed dog
      // stayed in the queue, counts and report forever (MYK9-1000). The fetch
      // has no scope filter, so a complete full fetch returns every row this
      // session may read; the engine forces that full sync when the device
      // holds more rows than the server counts, and skips the cleanup unless
      // the fetch returned the whole count.
      cleanupStaleRowsOnFullSync: true,
      // When the LAST visible row is removed elsewhere the count and fetch read
      // 0 of 0, the same answer an RLS gap gives (MYK9-880), so the engine
      // keeps a warm replica unless this proves the held ids gone. The proof
      // counts them ignoring RLS: a row the caller merely can't see still
      // counts, and only rows really deleted read zero.
      verifyScopeEmpty: async () => {
        // Every account's rows: ownerless or another account's rows are invisible
        // to the signed-in one, and an empty list would skip the proof (MYK9-1148).
        const held = (await this.getAllOrThrowIncludingOtherAccounts()).filter(
          row => row._localOnly !== true
        );
        return verifyWaitlistEntriesGone(held.map(row => row.id));
      },
    };

    const result = await syncReplicatedTable(
      this,
      adapter,
      {},
      {
        incrementalBufferMs: REPLICATION_INCREMENTAL_BUFFER_MS,
        ...(options?.forceFullSync ? { forceFullSync: true } : {}),
        ...(options?.signal ? { signal: options.signal } : {}),
        ...(options?.changeProbe ? { changeProbe: options.changeProbe } : {}),
      }
    );

    if (!result.success && result.error && !isAbortSyncError(result.error)) {
      logger.error(`[${this.getTableName()}] Sync failed:`, result.error);
      return { ...result, error: getSyncErrorMessage(result.error) };
    }

    return result;
  }

  /**
   * Conflict resolution: Server-authoritative
   * Waitlist positions and offers are managed server-side, server always wins.
   */
  protected resolveConflict(
    _local: ReplicatedWaitlistEntry,
    remote: ReplicatedWaitlistEntry
  ): ReplicatedWaitlistEntry {
    return remote;
  }

  /**
   * Get all waitlist entries for a specific class
   */
  async getByClass(classId: string): Promise<ReplicatedWaitlistEntry[]> {
    const all = await this.getAllOrThrow();
    return all.filter(e => e.classId === classId);
  }

  /**
   * Get all waitlist entries for a specific dog
   */
  async getByDog(dogId: string): Promise<ReplicatedWaitlistEntry[]> {
    const all = await this.getAllOrThrow();
    return all.filter(e => e.dogId === dogId);
  }

  /**
   * Get a waitlist entry by ID
   */
  async getById(id: string): Promise<ReplicatedWaitlistEntry | null> {
    return this.get(id);
  }
}

// Singleton export
export const replicatedWaitlistEntriesTable = new ReplicatedWaitlistEntriesTable();
