/**
 * Two windows of the app (an installed app plus a browser tab) share one
 * IndexedDB replica. When one window downloads a row first, the other window's
 * own download finds it already there, changes nothing, and so notified no one:
 * its screen kept the old list until a reload.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReplicatedTable } from './ReplicatedTable';
import { databaseManager } from './DatabaseManager';
import { NOTIFY_DEBOUNCE_MS } from '../constants';
import type { SyncResult } from '../types';

interface Row {
  id: string;
  name: string;
}

class Table extends ReplicatedTable<Row> {
  async sync(): Promise<SyncResult> {
    return {
      tableName: this.tableName,
      success: true,
      operation: 'full-sync',
      rowsAffected: 0,
      duration: 0,
    };
  }

  protected resolveConflict(_local: Row, remote: Row): Row {
    return remote;
  }
}

const heritage = { id: '1', name: 'Heartland Classic' };
const winter = { id: '2', name: 'Winter Show' };
/** Past the listener debounce, so a notification from the setup cannot carry a later write. */
const settle = () => new Promise(resolve => setTimeout(resolve, NOTIFY_DEBOUNCE_MS * 3));

describe('a row another window saved first', () => {
  beforeEach(async () => {
    await databaseManager.reset();
  });

  afterEach(async () => {
    await databaseManager.reset();
  });

  it('reaches this window’s subscribers', async () => {
    const name = `other_window_${Date.now()}`;
    const thisWindow = new Table(name);
    const otherWindow = new Table(name);
    await thisWindow.batchSet([heritage]);
    const seen = vi.fn();
    thisWindow.subscribe(seen);
    await settle();
    expect(seen).toHaveBeenLastCalledWith([heritage]);

    await otherWindow.batchSet([heritage, winter]);
    // This window's own download of the same rows changes nothing.
    await thisWindow.batchSet([heritage, winter]);

    await vi.waitFor(() => expect(seen).toHaveBeenLastCalledWith([heritage, winter]));
  });

  it('is removed from this window’s list when the other window removes it', async () => {
    const name = `other_window_delete_${Date.now()}`;
    const thisWindow = new Table(name);
    const otherWindow = new Table(name);
    await thisWindow.batchSet([heritage, winter]);
    const seen = vi.fn();
    thisWindow.subscribe(seen);
    await settle();
    expect(seen).toHaveBeenLastCalledWith([heritage, winter]);

    await otherWindow.delete(winter.id);

    await vi.waitFor(() => expect(seen).toHaveBeenLastCalledWith([heritage]));
  });

  it('holds no channel open for a table nobody is subscribed to', async () => {
    const close = vi.spyOn(BroadcastChannel.prototype, 'close');
    const post = vi.spyOn(BroadcastChannel.prototype, 'postMessage');
    const table = new Table(`other_window_idle_${Date.now()}`);

    await table.batchSet([heritage]);
    expect(post).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);

    const unsubscribe = table.subscribe(vi.fn());
    expect(close).toHaveBeenCalledTimes(1);
    unsubscribe();
    expect(close).toHaveBeenCalledTimes(2);
    vi.restoreAllMocks();
  });
});
