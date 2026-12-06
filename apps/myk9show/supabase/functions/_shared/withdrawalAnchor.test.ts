import { describe, expect, it, vi } from 'vitest';
import {
  resolveWithdrawalAnchor,
  WITHDRAWAL_ANCHOR_MAX_HOPS,
  type WithdrawalAnchorRow,
} from './withdrawalAnchor.ts';

function fetcherFor(rows: WithdrawalAnchorRow[]) {
  const byId = new Map(rows.map(row => [row.id, row]));
  return vi.fn(async (id: string) => ({ data: byId.get(id) ?? null, error: null }));
}

const row = (
  id: string,
  movedFrom: string | null,
  withdrawnAt: string | null = null
): WithdrawalAnchorRow => ({ id, moved_from_entry_id: movedFrom, withdrawn_at: withdrawnAt });

describe('resolveWithdrawalAnchor (MYK9-2441)', () => {
  it('plain entry: uses the root’s own withdrawn_at without a lookup', async () => {
    const fetchRow = fetcherFor([]);
    await expect(
      resolveWithdrawalAnchor({
        moneyRootId: 'root',
        rootWithdrawnAt: '2026-05-15T12:00:00Z',
        fetchRow,
      })
    ).resolves.toEqual({ ok: true, withdrawnAt: '2026-05-15T12:00:00Z' });
    await expect(
      resolveWithdrawalAnchor({
        moneyRootId: 'root',
        rootWithdrawnAt: null,
        withdrawnEntryId: 'root',
        fetchRow,
      })
    ).resolves.toEqual({ ok: true, withdrawnAt: null });
    expect(fetchRow).not.toHaveBeenCalled();
  });

  it('single move: reads the destination’s withdrawn_at once it links to the root', async () => {
    const fetchRow = fetcherFor([row('dest', 'root', '2026-06-15T12:00:00Z'), row('root', null)]);
    await expect(
      resolveWithdrawalAnchor({
        moneyRootId: 'root',
        rootWithdrawnAt: null,
        withdrawnEntryId: 'dest',
        fetchRow,
      })
    ).resolves.toEqual({ ok: true, withdrawnAt: '2026-06-15T12:00:00Z' });
  });

  it('multi-step move: walks every hop back to the root', async () => {
    const fetchRow = fetcherFor([
      row('third', 'second', '2026-06-15T12:00:00Z'),
      row('second', 'first'),
      row('first', 'root'),
      row('root', null),
    ]);
    await expect(
      resolveWithdrawalAnchor({
        moneyRootId: 'root',
        rootWithdrawnAt: null,
        withdrawnEntryId: 'third',
        fetchRow,
      })
    ).resolves.toEqual({ ok: true, withdrawnAt: '2026-06-15T12:00:00Z' });
  });

  it('a destination that is not withdrawn yields no date (manual review), not the root’s', async () => {
    const fetchRow = fetcherFor([row('dest', 'root', null)]);
    await expect(
      resolveWithdrawalAnchor({
        moneyRootId: 'root',
        rootWithdrawnAt: '2026-05-15T12:00:00Z',
        withdrawnEntryId: 'dest',
        fetchRow,
      })
    ).resolves.toEqual({ ok: true, withdrawnAt: null });
  });

  it('refuses a row that does not descend from the root (borrowed withdrawal date)', async () => {
    const fetchRow = fetcherFor([
      row('stranger', 'other-root', '2026-05-01T12:00:00Z'),
      row('other-root', null),
    ]);
    await expect(
      resolveWithdrawalAnchor({
        moneyRootId: 'root',
        rootWithdrawnAt: null,
        withdrawnEntryId: 'stranger',
        fetchRow,
      })
    ).resolves.toEqual({ ok: false, error: 'withdrawn_entry_mismatch' });
  });

  it('refuses the root’s ancestor and a missing row', async () => {
    const fetchRow = fetcherFor([row('root', 'older'), row('older', null, '2026-05-01T12:00:00Z')]);
    await expect(
      resolveWithdrawalAnchor({
        moneyRootId: 'root',
        rootWithdrawnAt: null,
        withdrawnEntryId: 'older',
        fetchRow,
      })
    ).resolves.toEqual({ ok: false, error: 'withdrawn_entry_mismatch' });
    await expect(
      resolveWithdrawalAnchor({
        moneyRootId: 'root',
        rootWithdrawnAt: null,
        withdrawnEntryId: 'gone',
        fetchRow,
      })
    ).resolves.toEqual({ ok: false, error: 'withdrawn_entry_mismatch' });
  });

  it('stops on a cycle that never reaches the root', async () => {
    const fetchRow = fetcherFor([row('a', 'b', '2026-05-01T12:00:00Z'), row('b', 'a')]);
    await expect(
      resolveWithdrawalAnchor({
        moneyRootId: 'root',
        rootWithdrawnAt: null,
        withdrawnEntryId: 'a',
        fetchRow,
      })
    ).resolves.toEqual({ ok: false, error: 'withdrawn_entry_mismatch' });
  });

  it('stops past the hop cap', async () => {
    const depth = WITHDRAWAL_ANCHOR_MAX_HOPS + 2;
    const rows = Array.from({ length: depth }, (_, i) =>
      row(`n${i}`, i === depth - 1 ? 'root' : `n${i + 1}`, i === 0 ? '2026-05-01T12:00:00Z' : null)
    );
    const fetchRow = fetcherFor(rows);
    await expect(
      resolveWithdrawalAnchor({
        moneyRootId: 'root',
        rootWithdrawnAt: null,
        withdrawnEntryId: 'n0',
        fetchRow,
      })
    ).resolves.toEqual({ ok: false, error: 'withdrawn_entry_mismatch' });
  });

  it('reports a failed read as a lookup failure, not a mismatch', async () => {
    const fetchRow = vi.fn(async () => ({ data: null, error: { message: 'boom' } }));
    await expect(
      resolveWithdrawalAnchor({
        moneyRootId: 'root',
        rootWithdrawnAt: null,
        withdrawnEntryId: 'dest',
        fetchRow,
      })
    ).resolves.toEqual({ ok: false, error: 'withdrawn_entry_lookup_failed' });
  });
});
