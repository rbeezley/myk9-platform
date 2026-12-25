import {
  REPLICATION_INCREMENTAL_BUFFER_MS,
  ReplicatedTable,
  parseUpdatedAtMs,
  syncReplicatedTable,
  type RowRefetchAdapter,
  type SyncReplicatedTableAdapter,
  type SyncResult,
  type SyncOptions,
} from '@myk9/replication';
import { logger } from '@myk9/core';

import { supabase } from '@/services/database/supabaseClient';
import type { ReportScope } from '@/lib/reports/types';

import { fetchKeysetPages, type KeysetQuery } from './keysetPager';
import { verifyPaperworkPrintsEmpty } from './paperworkPrintsScopeProof';
import { getSyncErrorMessage, isAbortSyncError } from './syncErrorUtils';

type PaperworkPrintScopeKind = ReportScope['kind'];

interface PaperworkPrintRow {
  id: string;
  show_id: string;
  trial_id: string | null;
  class_id: string | null;
  scope_kind: PaperworkPrintScopeKind;
  report_id: string;
  coverage: Record<string, unknown>;
  fingerprint: string;
  printed_by: string;
  printed_by_name: string;
  printed_at: string;
  voided_at: string | null;
  voided_by: string | null;
  void_reason: string | null;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface ReplicatedPaperworkPrint {
  id: string;
  showId: string;
  trialId?: string | undefined;
  classId?: string | undefined;
  scopeKind: PaperworkPrintScopeKind;
  reportId: string;
  coverage: Record<string, unknown>;
  fingerprint: string;
  printedBy: string;
  printedByName: string;
  printedAt: string;
  voidedAt?: string | undefined;
  voidedBy?: string | undefined;
  voidReason?: string | undefined;
  createdAt?: string | undefined;
  updatedAt?: string | undefined;
  _version?: number | undefined;
  _lastModified?: Date | undefined;
  _syncStatus?: 'synced' | 'pending' | 'error' | 'conflict' | undefined;
  _localOnly?: boolean | undefined;
}

export interface ConfirmPaperworkPrintInput {
  id?: string | undefined;
  scope: ReportScope;
  reportId: string;
  coverage: Record<string, unknown>;
  fingerprint: string;
  printedBy: string;
  printedByName: string;
  printedAt?: string | undefined;
}

interface PaperworkPrintQuery {
  select(columns: string): PaperworkPrintQuery;
  eq(column: string, value: string): PaperworkPrintQuery;
  gt(column: string, value: string): PaperworkPrintQuery;
  in(
    column: string,
    values: string[]
  ): Promise<{
    data: PaperworkPrintRow[] | null;
    error: { message: string } | null;
  }>;
  order(
    column: string,
    options: { ascending: boolean }
  ): Promise<{
    data: PaperworkPrintRow[] | null;
    error: { message: string } | null;
  }>;
}

/** The builder surface the shared keyset pager walks (MYK9-2420). */
interface PaperworkPagedQuery extends KeysetQuery<PaperworkPagedQuery> {
  eq(column: string, value: string): PaperworkPagedQuery;
}

/** MYK9-3579: the server stamps `updated_at` itself and no queued write sends it. */
const PAPERWORK_PRINT_COMPARE_POLICY = { serverOwnedFields: ['updatedAt'] };

/** The queued columns of a void (`toVoidPayload`). */
const VOID_COLUMNS = ['voided_at', 'voided_by', 'void_reason'] as const;

/** The server row carries the very void this device holds: who, why and when. */
function isSameVoid(local: ReplicatedPaperworkPrint, remote: ReplicatedPaperworkPrint): boolean {
  return (
    !!local.voidedAt &&
    !!remote.voidedAt &&
    Date.parse(local.voidedAt) === Date.parse(remote.voidedAt) &&
    local.voidedBy === remote.voidedBy &&
    local.voidReason === remote.voidReason
  );
}

const paperworkPagedClient = supabase as unknown as {
  from(table: 'paperwork_prints'): { select(columns: string): PaperworkPagedQuery };
};

const paperworkClient = supabase as unknown as {
  from(table: 'paperwork_prints'): PaperworkPrintQuery;
};

export function rowToPaperworkPrint(row: PaperworkPrintRow): ReplicatedPaperworkPrint {
  return {
    id: row.id,
    showId: row.show_id,
    scopeKind: row.scope_kind,
    ...(row.trial_id ? { trialId: row.trial_id } : {}),
    ...(row.class_id ? { classId: row.class_id } : {}),
    reportId: row.report_id,
    coverage: row.coverage,
    fingerprint: row.fingerprint,
    printedBy: row.printed_by,
    printedByName: row.printed_by_name,
    printedAt: row.printed_at,
    ...(row.voided_at ? { voidedAt: row.voided_at } : {}),
    ...(row.voided_by ? { voidedBy: row.voided_by } : {}),
    ...(row.void_reason ? { voidReason: row.void_reason } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    _version: row.version,
  };
}

export class ReplicatedPaperworkPrintsTable extends ReplicatedTable<ReplicatedPaperworkPrint> {
  /** Rows are kept per signed-in account: another account's cache is invisible (MYK9-1133). */
  override usesAccountOwnedRows(): boolean {
    return true;
  }

  constructor() {
    super('paperwork_prints', { logger });
  }

  /**
   * Reads rows by id the way `sync` does, so a full-row UPDATE rejected for a
   * stale OCC token can re-fetch its row and rebase or surface (MYK9-771).
   */
  protected override getRowRefetchAdapter(): RowRefetchAdapter<
    PaperworkPrintRow,
    ReplicatedPaperworkPrint
  > {
    return {
      fetchRowsById: async ids => {
        const { data, error } = await paperworkClient
          .from('paperwork_prints')
          .select('*')
          .in('id', ids);
        if (error) throw new Error(`Supabase query failed: ${error.message}`);
        return data ?? [];
      },
      getRemoteId: row => row.id,
      toLocalRow: rowToPaperworkPrint,
      rebuildUpdatePayload: row => this.toVoidPayload(row),
      dirtyRowComparePolicy: PAPERWORK_PRINT_COMPARE_POLICY,
    };
  }

  /**
   * MYK9-3579: a void that landed before its reply (a reload, a lost connection) is
   * already done. Sending it again is refused, because a voided record is immutable,
   * so the queued write is dropped and the row goes clean.
   */
  override async reconcileDirtyRow(
    id: string,
    params: Parameters<ReplicatedTable<ReplicatedPaperworkPrint>['reconcileDirtyRow']>[1]
  ): Promise<boolean> {
    const local = (await this.getReplicatedRow(id))?.data;
    const landed = !!local && isSameVoid(local, params.remote);
    return super.reconcileDirtyRow(
      id,
      landed ? { ...params, dropQueuedFields: VOID_COLUMNS } : params
    );
  }

  async sync(syncScopeId?: string, options?: Partial<SyncOptions>): Promise<SyncResult> {
    const showId = syncScopeId?.trim();
    if (!showId) {
      return {
        tableName: this.getTableName(),
        success: true,
        operation: 'incremental-sync',
        rowsAffected: 0,
        duration: 0,
      };
    }

    const adapter: SyncReplicatedTableAdapter<PaperworkPrintRow, ReplicatedPaperworkPrint> = {
      ...this.getRowRefetchAdapter(),
      // MYK9-2420: paged by keyset until an empty page, with the sync's abort signal.
      // A full sync arrives with `since` already at zero, so it reads every row.
      fetchRemoteRows: async ({ since, signal }) =>
        (await fetchKeysetPages({
          background: true,
          base: () => paperworkPagedClient.from('paperwork_prints').select('*'),
          since,
          signal,
          scope: query => query.eq('show_id', showId),
          errorPrefix: 'Paperwork print refresh failed',
        })) as unknown as PaperworkPrintRow[],
      getRemoteUpdatedAt: row => parseUpdatedAtMs(row.updated_at),
      filterLocalRows: rows => rows.filter(row => row.showId === showId),
      // A zero-row full sync over another account's rows is stamped only when
      // this caller's own read of the show is proven empty (MYK9-880, MYK9-2080).
      verifyScopeEmpty: () => verifyPaperworkPrintsEmpty(showId),
      resolveConflict: (local, remote) => this.resolveConflict(local, remote),
    };

    const result = await syncReplicatedTable(
      this,
      adapter,
      { value: showId },
      {
        incrementalBufferMs: REPLICATION_INCREMENTAL_BUFFER_MS,
        ...(options?.signal ? { signal: options.signal } : {}),
      }
    );
    if (!result.success && result.error && !isAbortSyncError(result.error)) {
      logger.error(`[${this.getTableName()}] Sync failed:`, result.error);
      return { ...result, error: getSyncErrorMessage(result.error) };
    }
    return result;
  }

  async confirmPrinted(input: ConfirmPaperworkPrintInput): Promise<ReplicatedPaperworkPrint> {
    const id = input.id ?? crypto.randomUUID();
    const now = input.printedAt ?? new Date().toISOString();
    const record: ReplicatedPaperworkPrint = {
      id,
      showId: input.scope.showId,
      scopeKind: input.scope.kind,
      ...(input.scope.kind === 'trial' || input.scope.kind === 'class'
        ? { trialId: input.scope.trialId }
        : {}),
      ...(input.scope.kind === 'class' ? { classId: input.scope.classId } : {}),
      reportId: input.reportId,
      coverage: input.coverage,
      fingerprint: input.fingerprint,
      printedBy: input.printedBy,
      printedByName: input.printedByName.trim(),
      printedAt: now,
      createdAt: now,
      updatedAt: now,
      _version: 1,
      _lastModified: new Date(now),
      _syncStatus: 'pending',
      _localOnly: true,
    };
    await this.writeAndQueue(id, record, {
      operation: 'INSERT',
      payload: this.toInsertRow(record),
    });
    return record;
  }

  async voidPrint(input: {
    id: string;
    voidedBy: string;
    reason: string;
    voidedAt?: string | undefined;
  }): Promise<void> {
    const existing = await this.get(input.id);
    if (!existing) throw new Error('Paperwork print record not found.');
    if (existing.voidedAt) throw new Error('Paperwork print record is already marked incorrect.');
    const voidedAt = input.voidedAt ?? new Date().toISOString();
    const updated: ReplicatedPaperworkPrint = {
      ...existing,
      voidedAt,
      voidedBy: input.voidedBy,
      voidReason: input.reason.trim(),
      updatedAt: voidedAt,
      _lastModified: new Date(voidedAt),
      _syncStatus: 'pending',
    };
    await this.writeAndQueue(input.id, updated, {
      operation: 'UPDATE',
      payload: this.toVoidPayload(updated),
    });
  }

  /** One show's print records, through the show index (MYK9-792). */
  async getByShow(showId: string): Promise<ReplicatedPaperworkPrint[]> {
    return this.getByShowOrThrow(showId);
  }

  /** Only clean rows reach here (dirty ones are held back by the sync); the data-level `_syncStatus` goes stale after an ack (MYK9-1050). */
  protected resolveConflict(
    _local: ReplicatedPaperworkPrint,
    remote: ReplicatedPaperworkPrint
  ): ReplicatedPaperworkPrint {
    return remote;
  }

  protected override rebuildUpdatePayload(
    record: ReplicatedPaperworkPrint
  ): Record<string, unknown> {
    return this.toVoidPayload(record);
  }

  private toInsertRow(record: ReplicatedPaperworkPrint): Record<string, unknown> {
    return {
      id: record.id,
      show_id: record.showId,
      trial_id: record.trialId ?? null,
      class_id: record.classId ?? null,
      scope_kind: record.scopeKind,
      report_id: record.reportId,
      coverage: record.coverage,
      fingerprint: record.fingerprint,
      printed_by: record.printedBy,
      printed_by_name: record.printedByName,
      printed_at: record.printedAt,
    };
  }

  /**
   * Only the three void columns, and deliberately no `id`: `authenticated` may UPDATE
   * these columns and nothing else, so naming any other column (even an unchanged `id`)
   * is refused 42501. The queue addresses the row by the mutation's `rowId` (MYK9-1132).
   */
  private toVoidPayload(record: ReplicatedPaperworkPrint): Record<string, unknown> {
    return {
      voided_at: record.voidedAt ?? null,
      voided_by: record.voidedBy ?? null,
      void_reason: record.voidReason ?? null,
    };
  }
}

export const replicatedPaperworkPrintsTable = new ReplicatedPaperworkPrintsTable();
