import { describe, expect, it } from 'vitest';
import {
  CLOSED_SHOW_ACCEPT_REASON,
  CLOSED_SHOW_ADD_ENTRY_REASON,
  CLOSED_SHOW_STATUS_REASON,
  getClosedShowEntryBlock,
  getClosedShowStatusBlock,
  isShowClosedForEntries,
} from './closedShowEntryBlock';
import { CHANGE_CLASS_REOPEN_REASON, getChangeClassBlock } from './changeClassEligibility';

describe('closed show entry block (MYK9-2622)', () => {
  it('reads a completed show as closed and anything else as open', () => {
    expect(isShowClosedForEntries('completed')).toBe(true);
    expect(isShowClosedForEntries('in_progress')).toBe(false);
    expect(isShowClosedForEntries(undefined)).toBe(false);
  });

  it('gives each write its plain reason on a closed show and none on an open one', () => {
    expect(getClosedShowEntryBlock(true, 'accept')).toBe('Reopen the show to accept entries.');
    expect(getClosedShowEntryBlock(true, 'add')).toBe(CLOSED_SHOW_ADD_ENTRY_REASON);
    expect(getClosedShowEntryBlock(true, 'status')).toBe(CLOSED_SHOW_STATUS_REASON);
    expect(getClosedShowEntryBlock(false, 'accept')).toBeNull();
    expect(getClosedShowEntryBlock(undefined, 'add')).toBeNull();
  });

  it('refuses only the status targets that put a dog back, never ones that remove it', () => {
    expect(getClosedShowStatusBlock(true, 'accepted')).toBe(CLOSED_SHOW_ACCEPT_REASON);
    expect(getClosedShowStatusBlock(true, 'pending')).toBe(CLOSED_SHOW_STATUS_REASON);
    for (const target of ['rejected', 'scratched', 'withdrawn', 'completed']) {
      expect(getClosedShowStatusBlock(true, target)).toBeNull();
    }
    expect(getClosedShowStatusBlock(false, 'accepted')).toBeNull();
  });

  it('never carries an em dash', () => {
    for (const reason of [
      CLOSED_SHOW_ACCEPT_REASON,
      CLOSED_SHOW_ADD_ENTRY_REASON,
      CLOSED_SHOW_STATUS_REASON,
    ]) {
      expect(reason).not.toContain('—');
    }
  });

  it('Change class gives the reopen reason on a closed show even when the class reads upcoming', () => {
    const facts = { entryStatus: 'accepted', classStatusKind: undefined, isShowClosed: true };
    expect(getChangeClassBlock(facts)).toBe(CHANGE_CLASS_REOPEN_REASON);
    expect(getChangeClassBlock({ ...facts, isShowClosed: false })).toBeNull();
    expect(getChangeClassBlock({ ...facts, classStatusKind: 'muted' })).toBe(
      'Its class was cancelled.'
    );
  });
});
