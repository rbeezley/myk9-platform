import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import TrainingSection from './TrainingSection';
import type { TrainingJournalEntry } from '@/types/training';

const { createMock, updateMock, entriesRef } = vi.hoisted(() => ({
  createMock: vi.fn(),
  updateMock: vi.fn(),
  entriesRef: { current: [] as unknown[] },
}));

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'user-1' } }) }));
vi.mock('@/hooks/queries/useTrainingDatabase', () => ({
  useTrainingEntriesQuery: () => ({
    data: entriesRef.current,
    isLoading: false,
    isError: false,
    error: null,
  }),
  useTrainingGoalsQuery: () => ({ data: [] }),
  useCreateTrainingEntryMutation: () => ({ mutate: createMock }),
  useUpdateTrainingEntryMutation: () => ({ mutate: updateMock }),
  useDeleteTrainingEntryMutation: () => ({ mutateAsync: vi.fn() }),
  useCreateTrainingGoalMutation: () => ({ mutateAsync: vi.fn() }),
  useUpdateTrainingGoalMutation: () => ({ mutate: vi.fn() }),
}));

const { suggestionsMock } = vi.hoisted(() => ({
  suggestionsMock: vi.fn(() => [] as Array<{ element: string; text: string }>),
}));
vi.mock('./useTrainingSuggestions', () => ({ useTrainingSuggestions: suggestionsMock }));

const saved: TrainingJournalEntry = {
  id: 'entry-1',
  dog_id: 'dog-1',
  owner_id: 'user-1',
  title: 'Old drill',
  content: '',
  date: '2026-05-01',
  duration_minutes: 20,
  location: null,
  sport_tag: 'Buried',
  assessment: 'solid',
  linked_result_id: null,
  notes: null,
  goals: ['Buried', 'Interior'],
  created_at: '2026-05-01T00:00:00Z',
  updated_at: '2026-05-01T00:00:00Z',
};

beforeEach(() => {
  createMock.mockClear();
  updateMock.mockClear();
  entriesRef.current = [];
});

describe('TrainingSection saving', () => {
  it('saves the elements and the date the handler picked', () => {
    render(<TrainingSection dogId="dog-1" />);
    fireEvent.click(screen.getByRole('button', { name: /new training session/i }));

    fireEvent.change(screen.getByLabelText(/session title/i), { target: { value: 'Garage' } });
    fireEvent.change(screen.getByLabelText(/^date$/i), { target: { value: '2026-06-15' } });
    fireEvent.click(screen.getByRole('button', { name: 'Buried' }));
    fireEvent.click(screen.getByRole('button', { name: 'Vehicle' }));
    fireEvent.click(screen.getByRole('button', { name: /add entry/i }));

    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({
        date: '2026-06-15',
        sport_tag: 'Scent Work',
        goals: ['Buried', 'Vehicle'],
      })
    );
  });

  it('does not save a session dated in the future', () => {
    render(<TrainingSection dogId="dog-1" />);
    fireEvent.click(screen.getByRole('button', { name: /new training session/i }));
    fireEvent.change(screen.getByLabelText(/session title/i), { target: { value: 'Garage' } });
    fireEvent.change(screen.getByLabelText(/^date$/i), { target: { value: '2099-01-01' } });

    expect(screen.getByRole('alert')).toHaveTextContent(/future/i);
    fireEvent.click(screen.getByRole('button', { name: /add entry/i }));
    expect(createMock).not.toHaveBeenCalled();
  });

  it('keeps the saved date and elements when an entry is edited', () => {
    entriesRef.current = [saved];
    render(<TrainingSection dogId="dog-1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Old drill' }));

    expect(screen.getByRole('button', { name: 'Interior' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Buried' }));
    fireEvent.click(screen.getByRole('button', { name: /update entry/i }));

    expect(updateMock).toHaveBeenCalledWith({
      id: 'entry-1',
      updates: expect.objectContaining({
        date: '2026-05-01',
        sport_tag: 'Scent Work',
        goals: ['Interior'],
      }),
    });
  });

  it('shows the element of an older entry that stored it as the sport tag', () => {
    entriesRef.current = [{ ...saved, goals: [], sport_tag: 'Trailing' }];
    render(<TrainingSection dogId="dog-1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Old drill' }));

    expect(screen.getByRole('button', { name: 'Trailing' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
  });
});

describe('TrainingSection suggestions', () => {
  it('opens a new session with the suggested element picked', () => {
    suggestionsMock.mockReturnValue([
      { element: 'Buried', text: 'Qualified 1 of the last 4 runs.' },
    ]);
    render(<TrainingSection dogId="dog-1" />);

    fireEvent.click(screen.getByRole('button', { name: 'Log a Buried session' }));

    expect(screen.getByRole('button', { name: 'Buried' })).toHaveAttribute('aria-pressed', 'true');
    suggestionsMock.mockReturnValue([]);
  });
});
