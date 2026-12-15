import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PlainEntryError } from '@/features/registration/entrySubmitErrorCopy';
import { queryClient } from '@/lib/queryClient';

const saveOwnExhibitorNoteMock = vi.hoisted(() => vi.fn());
vi.mock('../exhibitorNotes', async importOriginal => ({
  ...(await importOriginal<typeof import('../exhibitorNotes')>()),
  saveOwnExhibitorNote: saveOwnExhibitorNoteMock,
}));

import {
  exhibitorNoteDraft,
  exhibitorNoteDraftKey,
  saveExhibitorNoteDraft,
  useExhibitorNoteDraftStore,
} from '../exhibitorNoteDraftStore';
import {
  EXHIBITOR_NOTE_SAVE_FAILED_MESSAGE,
  EXHIBITOR_NOTE_TOO_LONG_MESSAGE,
} from '../exhibitorNotes';

const KEY = exhibitorNoteDraftKey('user-1', 'show-1');
const store = () => useExhibitorNoteDraftStore.getState();

describe('saveExhibitorNoteDraft (MYK9-3095)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useExhibitorNoteDraftStore.setState({ drafts: {} });
    saveOwnExhibitorNoteMock.mockImplementation(
      async (_show: string, note: string) => note || null
    );
  });

  it('saves a typed note, trimmed, for that show', async () => {
    store().setText(KEY, '  Arriving late on Saturday  ');

    await saveExhibitorNoteDraft('user-1', 'show-1');

    expect(saveOwnExhibitorNoteMock).toHaveBeenCalledWith('show-1', 'Arriving late on Saturday');
    expect(exhibitorNoteDraft(KEY)).toMatchObject({
      saved: 'Arriving late on Saturday',
      known: true,
      edited: false,
    });
  });

  it("puts the saved note in the Payment field's cache, so a stale read can't bring back the old one", async () => {
    const ownKey = ['exhibitor-note', 'own', 'show-1', 'person-1'];
    queryClient.setQueryData(ownKey, 'Run my dog first');
    store().setLoaded(KEY, 'Run my dog first');
    store().setText(KEY, '');

    await saveExhibitorNoteDraft('user-1', 'show-1');

    expect(queryClient.getQueryData(ownKey)).toBeNull();
    queryClient.removeQueries({ queryKey: ['exhibitor-note'] });
  });

  it('saves nothing when the note is unchanged or was never touched', async () => {
    await saveExhibitorNoteDraft('user-1', 'show-1');
    store().setLoaded(KEY, 'Run my dog first');
    await saveExhibitorNoteDraft('user-1', 'show-1');

    expect(saveOwnExhibitorNoteMock).not.toHaveBeenCalled();
  });

  it('a cleared note removes the one the server holds', async () => {
    store().setLoaded(KEY, 'Run my dog first');
    store().setText(KEY, '   ');

    await saveExhibitorNoteDraft('user-1', 'show-1');

    expect(saveOwnExhibitorNoteMock).toHaveBeenCalledWith('show-1', '');
    expect(exhibitorNoteDraft(KEY).saved).toBeNull();
  });

  it('never removes a note it could not read', async () => {
    store().setText(KEY, '');

    await saveExhibitorNoteDraft('user-1', 'show-1');

    expect(saveOwnExhibitorNoteMock).not.toHaveBeenCalled();
  });

  it('a late read never overwrites what she typed', () => {
    store().setText(KEY, 'My words');
    store().setLoaded(KEY, 'Older note');

    expect(exhibitorNoteDraft(KEY)).toMatchObject({ text: 'My words', saved: 'Older note' });
  });

  it('keeps each sign-in apart on a shared device', () => {
    store().setText(KEY, 'Mine');

    expect(exhibitorNoteDraft(exhibitorNoteDraftKey('user-2', 'show-1')).text).toBe('');
  });

  it('refuses a note over the limit before calling the server', async () => {
    store().setText(KEY, 'x'.repeat(501));

    await expect(saveExhibitorNoteDraft('user-1', 'show-1')).rejects.toThrow(
      EXHIBITOR_NOTE_TOO_LONG_MESSAGE
    );
    expect(saveOwnExhibitorNoteMock).not.toHaveBeenCalled();
  });

  it('a failed save stops the entry with a worded error', async () => {
    saveOwnExhibitorNoteMock.mockRejectedValue(new Error('network'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    store().setText(KEY, 'Arriving late');

    const attempt = saveExhibitorNoteDraft('user-1', 'show-1');

    await expect(attempt).rejects.toBeInstanceOf(PlainEntryError);
    await expect(attempt).rejects.toThrow(EXHIBITOR_NOTE_SAVE_FAILED_MESSAGE);
  });
});
