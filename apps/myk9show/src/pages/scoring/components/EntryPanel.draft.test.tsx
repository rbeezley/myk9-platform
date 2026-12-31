import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@/test/utils/testUtils';
import { DEFAULT_SESSION_SETTINGS } from '../paper-scoring-types';
import type { ScoringEntry } from '../types';
import { EntryPanel } from './EntryPanel';

const scored = {
  entryId: 'e1',
  callName: 'Willow',
  handler: 'Pat Handler',
  armband: 101,
  isScored: true,
  result: { qualification: 'Qualified', time: 42310, faults: 0 },
} as ScoringEntry;

function renderPanel(onDraftChange: (entry: ScoringEntry | null) => void) {
  const panel = (entry: ScoringEntry) => (
    <EntryPanel
      entry={entry}
      settings={DEFAULT_SESSION_SETTINGS}
      onSave={vi.fn()}
      onSaveAndNext={vi.fn()}
      onClose={vi.fn()}
      onDraftChange={onDraftChange}
      isSaving={false}
    />
  );
  const { rerender } = render(panel(scored));
  return (entry: ScoringEntry) => rerender(panel(entry));
}

/** MYK9-3833: only something typed keeps a dog that left the class on screen. */
describe('EntryPanel — unsaved input', () => {
  it('reports nothing for a saved score that was only looked at', () => {
    const onDraftChange = vi.fn();
    renderPanel(onDraftChange);
    const time = screen.getByLabelText(/search time/i);
    fireEvent.focus(time);
    fireEvent.blur(time);

    expect(onDraftChange).not.toHaveBeenCalledWith(scored);
  });

  it('counts a change back to the first values after a correction was saved', async () => {
    const onDraftChange = vi.fn();
    renderPanel(onDraftChange);
    fireEvent.change(screen.getByLabelText(/search time/i), { target: { value: '5000' } });
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
    await waitFor(() => expect(onDraftChange).toHaveBeenLastCalledWith(null));

    fireEvent.change(screen.getByLabelText(/search time/i), { target: { value: '4231' } });

    expect(onDraftChange).toHaveBeenLastCalledWith(scored);
  });

  it('reports the dog once its time is changed', () => {
    const onDraftChange = vi.fn();
    renderPanel(onDraftChange);
    fireEvent.change(screen.getByLabelText(/search time/i), { target: { value: '5000' } });

    expect(onDraftChange).toHaveBeenLastCalledWith(scored);
  });

  it('reports nothing when another device rescores the dog under an untouched form', () => {
    const onDraftChange = vi.fn();
    const rerender = renderPanel(onDraftChange);
    const rescored = { ...scored, result: { qualification: 'Not Qualified', time: 0, faults: 0 } };
    rerender(rescored as ScoringEntry);

    expect(onDraftChange).not.toHaveBeenCalledWith(rescored);
  });
});
