import type { PendingMutation } from './types';

/** The one RPC whose writes to an entry must keep their order (MYK9-1940). */
const ORDERED_RPC = 'ringside_update_entry';

/**
 * Writes to one row reach the server in the order they were made (MYK9-3263).
 *
 * The pass walks mutations oldest first. A row is held from the moment one of
 * its writes is reached until that write is acknowledged; anything that leaves
 * it unsent this pass (backoff, containment, a conflict hold, a failure) keeps
 * the row held, so every later write to the row waits for the next pass.
 * Sent early, a later write would carry the version from before the earlier one,
 * and if the earlier one had committed with its answer lost, it would conflict
 * with the device's own write and keep re-sending that version.
 *
 * Scope: ringside_update_entry writes only, the judge's and steward's path, which
 * carry targeted fields and the version they were based on. Other writes keep
 * their own rules (a class edit may go while a judge pick is backed off).
 *
 * Only this pass's queue counts: a write parked in the dead-letter store does not
 * hold its row, so a refused check-in never blocks the dog's score.
 */
export class RowOrderGate {
  private readonly held = new Set<string>();

  /** True when an earlier write to this row is still unsent this pass. Holds the row either way. */
  waitsBehindEarlierWrite(mutation: PendingMutation): boolean {
    if (mutation.rpc?.name !== ORDERED_RPC) return false;
    const key = rowKey(mutation);
    if (this.held.has(key)) return true;
    this.held.add(key);
    return false;
  }

  /**
   * The write left the queue (acknowledged, parked or gone): later writes to its row may go.
   * Only an ordered write releases, as only one acquires: an unrelated write to the same row
   * must not free a hold an earlier ringside write still has.
   */
  release(mutation: PendingMutation): void {
    if (mutation.rpc?.name !== ORDERED_RPC) return;
    this.held.delete(rowKey(mutation));
  }
}

function rowKey(mutation: PendingMutation): string {
  return `${mutation.tableName}\u0000${mutation.rowId}`;
}
