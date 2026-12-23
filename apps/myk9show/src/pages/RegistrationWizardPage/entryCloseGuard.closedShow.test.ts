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

describe('wizard on a cancelled show (MYK9-3356)', () => {
  const exhibitor = { ...base, workflowMode: 'exhibitor' as const, showStatus: 'cancelled' };

  it('holds an exhibitor with the cancelled reason, whatever the entry window says', () => {
    const availability = getEntryCloseAvailability({
      ...exhibitor,
      showId: 'show-1',
      entryOpenDate: '2999-01-01',
    });
    expect(availability).toMatchObject({
      canEnter: false,
      unavailableReason: 'show_closed',
      reason: 'This show was cancelled.',
    });
    expect(getEntrySubmitBlocker(exhibitor)).toBe('This show was cancelled.');
  });

  it('leaves staff as before', () => {
    expect(getEntrySubmitBlocker({ ...base, showStatus: 'cancelled' })).toBeNull();
  });
});

describe('wizard on a show moved back to draft (MYK9-3434)', () => {
  it('holds an exhibitor, and leaves the organizer workflows alone', () => {
    expect(getEntrySubmitBlocker({ ...base, workflowMode: 'exhibitor', showStatus: 'draft' })).toBe(
      'This show is not published right now.'
    );
    expect(getEntrySubmitBlocker({ ...base, showStatus: 'draft' })).toBeNull();
  });
});
