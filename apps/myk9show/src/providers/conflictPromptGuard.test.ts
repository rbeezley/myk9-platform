import { describe, expect, it } from 'vitest';
import { createConflictPromptGuard } from './conflictPromptGuard';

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
