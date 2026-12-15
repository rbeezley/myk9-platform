import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';

const fetchOwnExhibitorNoteMock = vi.hoisted(() => vi.fn());
vi.mock('../exhibitorNotes', async importOriginal => ({
  ...(await importOriginal<typeof import('../exhibitorNotes')>()),
  fetchOwnExhibitorNote: fetchOwnExhibitorNoteMock,
}));
vi.mock('@/hooks/useCurrentPersonId', () => ({ useCurrentPersonId: () => 'person-1' }));
vi.mock('@/hooks/useAuthContext', () => ({ useAuthContext: () => ({ user: { id: 'user-1' } }) }));

import { ExhibitorNoteField, EXHIBITOR_NOTE_LABEL } from '../ExhibitorNoteField';
import {
  exhibitorNoteDraft,
  exhibitorNoteDraftKey,
  useExhibitorNoteDraftStore,
} from '../exhibitorNoteDraftStore';

describe('ExhibitorNoteField (MYK9-3095)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useExhibitorNoteDraftStore.setState({ drafts: {} });
  });

  it('comes back filled with the note she left for this show before', async () => {
    fetchOwnExhibitorNoteMock.mockResolvedValue('Arriving late');
    render(<ExhibitorNoteField showId="show-1" />);

    const field = screen.getByLabelText(EXHIBITOR_NOTE_LABEL);
    await waitFor(() => expect((field as HTMLTextAreaElement).value).toBe('Arriving late'));
    expect(fetchOwnExhibitorNoteMock).toHaveBeenCalledWith('show-1', 'person-1');
    expect(screen.getByText('13 of 500 characters')).toBeTruthy();
  });

  it('keeps what she types for the submit to save', async () => {
    fetchOwnExhibitorNoteMock.mockResolvedValue(null);
    render(<ExhibitorNoteField showId="show-1" />);

    fireEvent.change(screen.getByLabelText(EXHIBITOR_NOTE_LABEL), {
      target: { value: 'Please run my dog first' },
    });

    expect(exhibitorNoteDraft(exhibitorNoteDraftKey('user-1', 'show-1')).text).toBe(
      'Please run my dog first'
    );
    expect(screen.getByLabelText(EXHIBITOR_NOTE_LABEL).getAttribute('maxlength')).toBe('500');
  });
});
