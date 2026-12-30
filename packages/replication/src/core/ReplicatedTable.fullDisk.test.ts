/**
 * MYK9-3766: a full disk fails the write. No saved row is deleted to make room.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { ReplicatedTable } from './ReplicatedTable';
import { databaseManager } from './DatabaseManager';
import { isQuotaExceededError } from '../quota-eviction';
import type { SyncResult } from '../types';

interface TestRow {
  id: string;
  name: string;
}

class TestTable extends ReplicatedTable<TestRow> {
  constructor() {
    super('full_disk');
  }

  async sync(): Promise<SyncResult> {
    return {
      tableName: this.getTableName(),
      success: true,
      operation: 'full-sync',
      rowsAffected: 0,
      duration: 0,
    };
  }

  protected resolveConflict(_local: TestRow, remote: TestRow): TestRow {
    return remote;
  }
}

/** Make every IDB `put` fail the way an exhausted storage quota does. */
function fillTheDisk(): () => void {
  const original = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function full(): never {
    const error = new Error('QuotaExceededError');
    error.name = 'AbortError';
    throw error;
  };
  return () => {
    IDBObjectStore.prototype.put = original;
  };
}

describe('a write on a full disk', () => {
  let table: TestTable;
  const saved = [
    { id: '1', name: 'Rex' },
    { id: '2', name: 'Bea' },
  ];

  beforeEach(async () => {
    await databaseManager.reset();
    table = new TestTable();
    await table.clearCache();
    await table.batchSet(saved);
  });

  afterEach(async () => {
    await databaseManager.reset();
  });

  it.each([
    ['one row', () => table.set('1', { id: '1', name: 'Max' })],
    ['an unsent edit', () => table.set('1', { id: '1', name: 'Max' }, true)],
    ['a download', () => table.batchSet([{ id: '3', name: 'Gus' }])],
  ])('rejects %s with the quota error and keeps every saved row', async (_label, write) => {
    const emptyTheDisk = fillTheDisk();
    try {
      await expect(write()).rejects.toSatisfy(isQuotaExceededError);
    } finally {
      emptyTheDisk();
    }

    expect((await table.getAll()).sort((a, b) => a.id.localeCompare(b.id))).toEqual(saved);
  });
});
