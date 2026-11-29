import { conflictIdentity, type ReplicationConflictSnapshot } from '@myk9/replication';
import type { ConflictPrompt } from './conflictChoices';

/**
 * A choice was refused because the row now holds a different conflict: put that one in front of
 * the person. A row that is no longer in conflict has nothing left to ask.
 */
export async function askAgainIfChanged(
  table: { getConflictedRows(): Promise<ReplicationConflictSnapshot<{ id: string }>[]> },
  refused: ConflictPrompt & { rowId: string }
): Promise<void> {
  const current = (await table.getConflictedRows()).find(c => c.rowId === refused.rowId);
  if (!current || conflictIdentity(current) === conflictIdentity(refused)) return;
  window.dispatchEvent(new CustomEvent('replication:conflict', { detail: current }));
}

/**
 * MYK9-2357: one actionable prompt per conflicted row. The notice id already keeps one on
 * screen, but an older prompt's buttons can still be clicked before the newer one replaces it,
 * and both prompts' buttons can be clicked together. Only the newest prompt for a row may act,
 * and only one choice runs for a row at a time.
 */
export function createConflictPromptGuard() {
  const newest = new Map<string, string>();
  const running = new Set<string>();

  return {
    /** A conflict arrived for the row: its prompt is now the one that counts. */
    register(rowKey: string, prompt: ConflictPrompt): void {
      newest.set(rowKey, conflictIdentity(prompt));
    },
    /** True when this prompt is the newest for the row and no choice is running; claims the row. */
    begin(rowKey: string, prompt: ConflictPrompt): boolean {
      if (newest.get(rowKey) !== conflictIdentity(prompt) || running.has(rowKey)) return false;
      running.add(rowKey);
      return true;
    },
    end(rowKey: string): void {
      running.delete(rowKey);
    },
    /** The row is settled: forget it. */
    settle(rowKey: string): void {
      newest.delete(rowKey);
      running.delete(rowKey);
    },
  };
}
