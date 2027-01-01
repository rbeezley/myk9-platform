// apps/myk9show/src/pages/scoring/components/SplitPanelView.test.tsx
import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';
import { SplitPanelView } from './SplitPanelView';
import { DEFAULT_SESSION_SETTINGS } from '../paper-scoring-types';
import type { ScoringEntry } from '../types';

function makeEntry(id: string, order: number, overrides: Partial<ScoringEntry> = {}): ScoringEntry {
  return {
    id: order,
    entryId: id,
    classId: 'c1',
    dogId: 'd1',
    callName: `Dog ${order}`,
    handler: 'Smith',
    breed: 'Lab',
    armband: 100 + order,
    status: 'pending',
    inRing: false,
    isScored: false,
    exhibitorOrder: order,
    ...overrides,
  };
}

const entries = [makeEntry('e1', 1), makeEntry('e2', 2)];

describe('SplitPanelView', () => {
  it('renders all entry rows', () => {
    render(
      <SplitPanelView
        entries={entries}
        settings={DEFAULT_SESSION_SETTINGS}
        selectedEntryId={null}
        onSelectEntry={vi.fn()}
        onSave={vi.fn()}
        onSaveAndNext={vi.fn()}
        isSaving={false}
      />
    );
    expect(screen.getByText('Dog 1')).toBeInTheDocument();
    expect(screen.getByText('Dog 2')).toBeInTheDocument();
  });

  it('does not render panel when no entry selected', () => {
    render(
      <SplitPanelView
        entries={entries}
        settings={DEFAULT_SESSION_SETTINGS}
        selectedEntryId={null}
        onSelectEntry={vi.fn()}
        onSave={vi.fn()}
        onSaveAndNext={vi.fn()}
        isSaving={false}
      />
    );
    expect(screen.queryByText(/result/i)).not.toBeInTheDocument();
  });

  it('renders panel when entry is selected', () => {
    render(
      <SplitPanelView
        entries={entries}
        settings={DEFAULT_SESSION_SETTINGS}
        selectedEntryId="e1"
        onSelectEntry={vi.fn()}
        onSave={vi.fn()}
        onSaveAndNext={vi.fn()}
        isSaving={false}
      />
    );
    expect(screen.getByText(/result/i)).toBeInTheDocument();
  });

  it('calls onSelectEntry when a row is clicked', async () => {
    const onSelectEntry = vi.fn();
    render(
      <SplitPanelView
        entries={entries}
        settings={DEFAULT_SESSION_SETTINGS}
        selectedEntryId={null}
        onSelectEntry={onSelectEntry}
        onSave={vi.fn()}
        onSaveAndNext={vi.fn()}
        isSaving={false}
      />
    );
    await userEvent.click(screen.getAllByRole('button')[0]);
    expect(onSelectEntry).toHaveBeenCalledWith('e1');
  });

  it('shows Q time, faults, and placement when all entries are scored', () => {
    render(
      <SplitPanelView
        entries={[
          makeEntry('e1', 1, {
            isScored: true,
            status: 'scored',
            placement: 1,
            result: { qualification: 'Qualified', time: 83450, faults: 2 },
          }),
          makeEntry('e2', 2, {
            isScored: true,
            status: 'scored',
            result: {
              qualification: 'Not Qualified',
              time: 0,
              faults: 0,
              reason: 'Incorrect Call',
            },
          }),
        ]}
        settings={DEFAULT_SESSION_SETTINGS}
        selectedEntryId={null}
        onSelectEntry={vi.fn()}
        onSave={vi.fn()}
        onSaveAndNext={vi.fn()}
        isSaving={false}
      />
    );

    expect(screen.getByText('1st')).toBeInTheDocument();
    expect(screen.getByText('1:23.45 · 2 faults')).toBeInTheDocument();
    expect(screen.getByText('Incorrect Call')).toBeInTheDocument();
  });

  it('does not show placement until all entries are scored', () => {
    render(
      <SplitPanelView
        entries={[
          makeEntry('e1', 1, {
            isScored: true,
            status: 'scored',
            placement: 1,
            result: { qualification: 'Qualified', time: 83450, faults: 0 },
          }),
          makeEntry('e2', 2),
        ]}
        settings={DEFAULT_SESSION_SETTINGS}
        selectedEntryId={null}
        onSelectEntry={vi.fn()}
        onSave={vi.fn()}
        onSaveAndNext={vi.fn()}
        isSaving={false}
      />
    );

    expect(screen.queryByText('1st')).not.toBeInTheDocument();
    expect(screen.getByText('1:23.45 · 0 faults')).toBeInTheDocument();
  });

  it('Cancel closes the panel', async () => {
    const onSelectEntry = vi.fn();
    render(
      <SplitPanelView
        entries={entries}
        settings={DEFAULT_SESSION_SETTINGS}
        selectedEntryId="e1"
        onSelectEntry={onSelectEntry}
        onSave={vi.fn()}
        onSaveAndNext={vi.fn()}
        isSaving={false}
      />
    );
    await userEvent.click(screen.getByRole('button', { name: /^cancel$/i }));
    expect(onSelectEntry).toHaveBeenCalledWith(null);
  });

  // MYK9-3902: on a phone the list is a short box, and Save & Next moves the selection.
  it('scrolls the list, not the page, to the dog being scored', () => {
    const rect = (top: number, bottom: number) => ({ top, bottom }) as DOMRect;
    const spy = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        if (this.dataset.testid === 'paper-run-list') return rect(100, 300);
        return this.dataset.active === 'true' ? rect(340, 420) : rect(0, 0);
      });
    render(
      <SplitPanelView
        entries={entries}
        settings={DEFAULT_SESSION_SETTINGS}
        selectedEntryId="e2"
        onSelectEntry={vi.fn()}
        onSave={vi.fn()}
        onSaveAndNext={vi.fn()}
        isSaving={false}
      />
    );
    expect(screen.getByTestId('paper-run-list').scrollTop).toBe(120);
    spy.mockRestore();
  });
});
