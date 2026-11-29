import { describe, expect, it, vi } from 'vitest';
import { askAgainIfChanged, createConflictPromptGuard } from './conflictPromptGuard';

const KEY = 'conflict:entries:e1';
const FIRST = { detectedAt: 100, remoteServerVersion: 5, localVersion: 2 };
const SECOND = { detectedAt: 200, remoteServerVersion: 6, localVersion: 2 };

describe('one actionable prompt per conflicted row (MYK9-2357)', () => {
  it('lets the newest prompt act and refuses the older one for the same row', () => {
    const guard = createConflictPromptGuard();
    guard.register(KEY, FIRST);
    guard.register(KEY, SECOND);

    expect(guard.begin(KEY, FIRST)).toBe(false);
    expect(guard.begin(KEY, SECOND)).toBe(true);
  });

  it('runs one choice at a time for a row, then allows another once it ends', () => {
    const guard = createConflictPromptGuard();
    guard.register(KEY, FIRST);

    expect(guard.begin(KEY, FIRST)).toBe(true);
    expect(guard.begin(KEY, FIRST)).toBe(false);
    guard.end(KEY);
    expect(guard.begin(KEY, FIRST)).toBe(true);
  });

  it('keeps rows apart', () => {
    const guard = createConflictPromptGuard();
    guard.register(KEY, FIRST);
    guard.register('conflict:entries:e2', SECOND);

    expect(guard.begin(KEY, FIRST)).toBe(true);
    expect(guard.begin('conflict:entries:e2', SECOND)).toBe(true);
  });
});

describe('asking again after a refusal', () => {
  it('puts the row current conflict in front of the person', async () => {
    const dispatch = vi.spyOn(window, 'dispatchEvent');
    const current = { ...SECOND, rowId: 'e1' };
    const table = { getConflictedRows: vi.fn(async () => [current]) };

    await askAgainIfChanged(table as never, { ...FIRST, rowId: 'e1' });

    const event = dispatch.mock.calls[0]?.[0] as CustomEvent;
    expect(event.type).toBe('replication:conflict');
    expect(event.detail).toBe(current);
    dispatch.mockRestore();
  });

  it('says nothing when the row is no longer in conflict', async () => {
    const dispatch = vi.spyOn(window, 'dispatchEvent');
    const table = { getConflictedRows: vi.fn(async () => []) };

    await askAgainIfChanged(table as never, { ...FIRST, rowId: 'e1' });

    expect(dispatch).not.toHaveBeenCalled();
    dispatch.mockRestore();
  });
});
