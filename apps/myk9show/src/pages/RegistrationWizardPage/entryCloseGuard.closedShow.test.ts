import { describe, expect, it } from 'vitest';
import { getEntryCloseAvailability, getEntrySubmitBlocker } from './entryCloseGuard';

const base = { isLateEntryMode: false, workflowMode: 'secretary_new' as const };

describe('wizard on a closed show (MYK9-2622)', () => {
  it('holds a staff entry on a completed show with the late-entry reason', () => {
    const availability = getEntryCloseAvailability({
      ...base,
      showId: 'show-1',
      showStatus: 'completed',
    });
    expect(availability.canEnter).toBe(false);
    expect(availability.unavailableReason).toBe('show_closed');
    expect(availability.reason).toBe('Reopen the show to add a late entry.');
    expect(getEntrySubmitBlocker({ ...base, showStatus: 'completed' })).toBe(
      'Reopen the show to add a late entry.'
    );
  });

  it('lets staff enter on an open show', () => {
    expect(
      getEntryCloseAvailability({ ...base, showId: 'show-1', showStatus: 'in_progress' }).canEnter
    ).toBe(true);
    expect(getEntrySubmitBlocker({ ...base, showStatus: undefined })).toBeNull();
  });

  it('leaves the exhibitor path to its own entry window', () => {
    expect(
      getEntrySubmitBlocker({ ...base, workflowMode: 'exhibitor', showStatus: 'completed' })
    ).toBeNull();
  });
});
