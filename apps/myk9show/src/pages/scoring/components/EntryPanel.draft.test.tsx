import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@/test/utils/testUtils';
import { DEFAULT_SESSION_SETTINGS } from '../paper-scoring-types';
import type { ScoringEntry } from '../types';
import { EntryPanel } from './EntryPanel';
import type { PaperDraftStore, PaperFormValues } from '../hooks/usePaperDrafts';

const scored = {
  entryId: 'e1',
  callName: 'Willow',
  handler: 'Pat Handler',
  armband: 101,
  isScored: true,
  result: { qualification: 'Qualified', time: 42310, faults: 0 },
} as ScoringEntry;

function fakeStore() {
  const values = new Map<string, PaperFormValues>();
  return {
    get: (entryId: string) => values.get(entryId),
    set: vi.fn(
      (entry: ScoringEntry, next: PaperFormValues) => void values.set(entry.entryId, next)
    ),
    discard: vi.fn((entryId: string) => void values.delete(entryId)),
  };
}

function renderPanel(drafts: PaperDraftStore) {
  const panel = (entry: ScoringEntry) => (
    <EntryPanel
      entry={entry}
      settings={DEFAULT_SESSION_SETTINGS}
      onSave={vi.fn()}
      onSaveAndNext={vi.fn()}
      onClose={vi.fn()}
      drafts={drafts}
      isSaving={false}
    />
  );
  const { rerender } = render(panel(scored));
  return (entry: ScoringEntry) => rerender(panel(entry));
}

/** MYK9-3833: only something typed is a draft. */
describe('EntryPanel — unsaved input', () => {
  it('keeps nothing for a saved score that was only looked at', () => {
    const drafts = fakeStore();
    renderPanel(drafts);
    const time = screen.getByLabelText(/search time/i);
    fireEvent.focus(time);
    fireEvent.blur(time);

    expect(drafts.set).not.toHaveBeenCalled();
  });

  it('counts a change back to the first values after a correction was saved', async () => {
    const drafts = fakeStore();
    renderPanel(drafts);
    fireEvent.change(screen.getByLabelText(/search time/i), { target: { value: '5000' } });
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
    await waitFor(() => expect(drafts.get('e1')).toBeUndefined());

    fireEvent.change(screen.getByLabelText(/search time/i), { target: { value: '4231' } });

    expect(drafts.get('e1')).toMatchObject({ timeDigits: '0:42.31' });
  });

  it('keeps the entry once its time is changed', () => {
    const drafts = fakeStore();
    renderPanel(drafts);
    fireEvent.change(screen.getByLabelText(/search time/i), { target: { value: '5000' } });

    expect(drafts.set).toHaveBeenLastCalledWith(
      scored,
      expect.objectContaining({ result: 'Q', timeDigits: '0:50.00' })
    );
  });

  it('keeps nothing when another device rescores the dog under an untouched form', () => {
    const drafts = fakeStore();
    const rerender = renderPanel(drafts);
    rerender({ ...scored, result: { qualification: 'Not Qualified', time: 0, faults: 0 } });

    expect(drafts.set).not.toHaveBeenCalled();
  });
});
