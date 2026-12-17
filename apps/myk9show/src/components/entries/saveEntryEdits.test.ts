/**
 * MYK9-561: the Save Changes body only writes what actually CHANGED.
 *
 * The jump-height guard is the one this issue's round-1 review added: re-picking
 * the same value still writes `classEdits[id].jumpHeight`, and a handler edit
 * alone satisfies the dialog's `hasChanges()`, so an un-compared save fired the
 * RPC for a height nobody touched — raising 42501 on a checked-in entry AFTER
 * the handler write had already committed.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  updateEntryDetails: vi.fn(),
  updateEntryHandler: vi.fn(),
  queueHandlerChange: vi.fn(),
}));

vi.mock('@/services/replication', () => ({
  replicatedEntriesTable: { queueHandlerChange: mocks.queueHandlerChange },
}));

vi.mock('@/services/database/entries', () => ({
  updateEntryDetails: mocks.updateEntryDetails,
  updateEntryHandler: mocks.updateEntryHandler,
}));

import { saveEntryEdits } from './saveEntryEdits';

const classes = [{ id: 'entry-1', jumpHeight: '8"', handler: 'Pat Owner' }];

describe('saveEntryEdits', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.updateEntryDetails.mockResolvedValue({ error: null });
    mocks.updateEntryHandler.mockResolvedValue({ error: null });
    mocks.queueHandlerChange.mockResolvedValue(undefined);
  });

  it('does NOT call the jump-height RPC when the height is unchanged', async () => {
    const result = await saveEntryEdits({
      classes,
      // A handler edit plus a re-pick of the SAME height: exactly the shape that
      // used to fire a pointless second write.
      classEdits: { 'entry-1': { handler: 'Sam Handler', jumpHeight: '8"' } },
    });

    expect(mocks.updateEntryHandler).toHaveBeenCalledTimes(1);
    expect(mocks.updateEntryDetails).not.toHaveBeenCalled();
    expect(result.error).toBeNull();
  });

  it('calls it when the height really changed', async () => {
    await saveEntryEdits({
      classes,
      classEdits: { 'entry-1': { jumpHeight: '12"' } },
    });

    expect(mocks.updateEntryDetails).toHaveBeenCalledWith({
      entryId: 'entry-1',
      jumpHeight: '12"',
    });
  });

  it('skips a withdrawn row and a row with no edits at all', async () => {
    await saveEntryEdits({
      classes: [...classes, { id: 'entry-2', jumpHeight: '8"' }],
      classEdits: { 'entry-1': { jumpHeight: '12"', status: 'withdrawn' } },
    });

    expect(mocks.updateEntryDetails).not.toHaveBeenCalled();
  });

  it('skips a row just Pulled in the same session (MYK9-652)', async () => {
    // Edit the height, then Pull the same row, then Save: the dialog's
    // handleConfirmPull writes status 'scratched', and the row has left the
    // class exactly as a withdrawal has.
    await saveEntryEdits({
      classes,
      classEdits: { 'entry-1': { jumpHeight: '12"', status: 'scratched' } },
    });

    expect(mocks.updateEntryDetails).not.toHaveBeenCalled();
  });

  it('turns a jump-height SQLSTATE into a sentence, not the raw Postgres text', async () => {
    mocks.updateEntryDetails.mockResolvedValue({
      error: {
        code: '42501',
        message: 'Entry 22eb47a9-0000-0000-0000-000000000000 is checked in at the show',
      },
    });

    const result = await saveEntryEdits({
      classes,
      classEdits: { 'entry-1': { jumpHeight: '12"' } },
    });

    expect(result.error).toBe(
      'This jump height can no longer be changed — ask the secretary to change it.'
    );
    expect(result.error).not.toContain('22eb47a9');
  });

  it('stops at a failed handler write and never reaches the height', async () => {
    mocks.updateEntryHandler.mockResolvedValue({ error: { message: 'nope' } });

    const result = await saveEntryEdits({
      classes,
      classEdits: { 'entry-1': { handler: 'Sam Handler', jumpHeight: '12"' } },
    });

    expect(result.error).toBe("We couldn't update the handler. Try again.");
    expect(mocks.updateEntryDetails).not.toHaveBeenCalled();
  });
});

/**
 * MYK9-665. The printed handler is `entries.handler` (free text); junior status
 * and the AKC junior handler number are read through `entries.handler_id`.
 * Text corrections preserve that load-bearing link for both caller tiers.
 *
 * Asserted on the RPC call args: the client carries the stored identity and
 * omits the legacy clear parameter.
 */
describe('MYK9-665: handler_id stays load-bearing across text corrections', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.updateEntryDetails.mockResolvedValue({ error: null });
    mocks.updateEntryHandler.mockResolvedValue({ error: null });
  });

  it('does not send the legacy clearHandlerId argument', async () => {
    // `handler_id` is load-bearing for the exhibitor's own
    // self check-in, the at-show queue and the "is this my entry?" predicate.
    // The stale-link problem is solved on the READ side by
    // `resolveHandlerPerson`; the RPC preserves the link during text edits.
    await saveEntryEdits({
      classes,
      classEdits: { 'entry-1': { handler: 'Sam Handler' } },
    });

    expect(mocks.updateEntryHandler).toHaveBeenCalledWith({
      entryId: 'entry-1',
      handler: 'Sam Handler',
      handlerId: null,
      clearHandlerId: false,
    });
  });

  it('does not write at all when the handler did not change', () => {
    // The guard must not turn "no change" into a clearing write — that would
    // drop a correct handler_id on every unrelated save.
    return saveEntryEdits({
      classes,
      classEdits: { 'entry-1': { jumpHeight: '12"' } },
    }).then(() => {
      expect(mocks.updateEntryHandler).not.toHaveBeenCalled();
    });
  });

  it('sends a manager clear even when handler text is unchanged', async () => {
    await saveEntryEdits({
      classes,
      classEdits: {
        'entry-1': { clearHandlerId: true },
      },
    });

    expect(mocks.updateEntryHandler).toHaveBeenCalledWith({
      entryId: 'entry-1',
      handler: 'Pat Owner',
      handlerId: null,
      clearHandlerId: true,
    });
  });

  describe('with no connection (MYK9-3139)', () => {
    beforeEach(() => {
      mocks.queueHandlerChange.mockReset();
      mocks.queueHandlerChange.mockResolvedValue(undefined);
    });

    it('saves the handler change on the device instead of calling the server', async () => {
      const result = await saveEntryEdits({
        classes,
        classEdits: { 'entry-1': { handler: 'Sam Handler' } },
        queueWhenOffline: true,
      });

      expect(mocks.queueHandlerChange).toHaveBeenCalledWith({
        entryId: 'entry-1',
        handler: 'Sam Handler',
        handlerId: null,
        clearHandlerId: false,
      });
      expect(mocks.updateEntryHandler).not.toHaveBeenCalled();
      expect(result.error).toBeNull();
    });

    it('passes the clear-link request through', async () => {
      await saveEntryEdits({
        classes,
        classEdits: { 'entry-1': { clearHandlerId: true } },
        queueWhenOffline: true,
      });
      expect(mocks.queueHandlerChange).toHaveBeenCalledWith(
        expect.objectContaining({ entryId: 'entry-1', clearHandlerId: true })
      );
    });

    it('saves nothing and says so when a jump height change needs a connection', async () => {
      const result = await saveEntryEdits({
        classes,
        classEdits: { 'entry-1': { handler: 'Sam Handler', jumpHeight: '12"' } },
        queueWhenOffline: true,
      });

      expect(result.error).toBe('Changing a jump height needs a connection.');
      expect(mocks.queueHandlerChange).not.toHaveBeenCalled();
      expect(mocks.updateEntryDetails).not.toHaveBeenCalled();
    });

    it('reports a failed local save in words', async () => {
      mocks.queueHandlerChange.mockRejectedValue(new Error('not cached'));
      const result = await saveEntryEdits({
        classes,
        classEdits: { 'entry-1': { handler: 'Sam Handler' } },
        queueWhenOffline: true,
      });
      expect(result.error).toBe("We couldn't save the handler on this device. Try again.");
    });
  });
});
