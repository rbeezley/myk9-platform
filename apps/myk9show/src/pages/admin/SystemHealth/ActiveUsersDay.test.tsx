import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import type { PresenceDayData } from '@/features/admin-system-health/presenceDay';

const state = vi.hoisted(() => ({
  value: {} as {
    data?: PresenceDayData;
    isLoading: boolean;
    error: unknown;
    refetch: () => void;
    dataUpdatedAt: number;
  },
  calls: [] as unknown[],
}));
vi.mock('@/features/admin-system-health/usePresenceDay', () => ({
  usePresenceDay: (day: string | null, showId: string | null) => {
    state.calls.push([day, showId]);
    return state.value;
  },
}));

import { ActiveUsersDay } from './ActiveUsersDay';

const START = '2026-12-21T06:00:00Z';
const data = (points: PresenceDayData['points']): PresenceDayData => ({
  day: '2026-12-21',
  today: '2026-12-21',
  day_start: START,
  day_end: '2026-12-22T06:00:00Z',
  first_recorded_at: '2026-12-13T00:00:00Z',
  zeros_recorded_since: '2026-12-13T00:00:00Z',
  last_count_at: points.at(-1)?.at ?? null,
  entry_opens_at: null,
  points,
  shows: [{ show_id: 'old-show', name: 'Show from October' }],
});

const onDay = vi.fn();
const renderDay = () =>
  render(<ActiveUsersDay day={null} showId={null} onDay={onDay} onShow={vi.fn()} />);

describe('ActiveUsersDay', () => {
  beforeEach(() => {
    onDay.mockClear();
    state.value = {
      data: data([
        { at: '2026-12-21T06:03:00Z', users: 0 },
        { at: '2026-12-21T06:08:00Z', users: 29 },
      ]),
      isLoading: false,
      error: null,
      refetch: vi.fn(),
      dataUpdatedAt: Date.parse('2026-12-21T06:20:00Z'),
    };
  });

  it('shows the day peak with its Central time', () => {
    renderDay();
    expect(screen.getByText('signed-in peak on Mon, Dec 21, at 12:08 AM')).toBeInTheDocument();
    expect(screen.getByText(/Load-test users are included/)).toBeInTheDocument();
  });

  it('says which day the latest count was taken', () => {
    renderDay();
    expect(
      screen.getByText('Latest count, all shows: Mon, Dec 21, 12:08 AM Central')
    ).toBeInTheDocument();
  });

  it('lists every slot in the table, saying which have no count', () => {
    renderDay();
    fireEvent.click(screen.getByRole('button', { name: 'Show as table' }));
    expect(screen.getByRole('row', { name: '12:03 AM 0 Not counted' })).toBeInTheDocument();
    expect(
      screen.getByRole('row', { name: '12:10 AM No count recorded Not counted' })
    ).toBeInTheDocument();
  });

  it('shows signed-out devices beside signed-in accounts, never added together', () => {
    state.value.data = data([
      { at: '2026-12-21T06:03:00Z', users: 3, signed_out: 0 },
      { at: '2026-12-21T06:08:00Z', users: 29, signed_out: 44 },
    ]);
    renderDay();
    expect(screen.getByText('signed-out devices at most, at 12:08 AM')).toBeInTheDocument();
    expect(screen.getByText('44')).toBeInTheDocument();
    expect(screen.queryByText('73')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show as table' }));
    expect(screen.getByRole('row', { name: '12:03 AM 3 0' })).toBeInTheDocument();
  });

  it('says a day from before signed-out counting was not counted, not zero', () => {
    renderDay();
    expect(screen.getByText('Signed-out devices (not counted on this day)')).toBeInTheDocument();
    expect(screen.queryByText(/signed-out devices at most/)).not.toBeInTheDocument();
  });

  it('does not call a count left out of the peak uncounted', () => {
    state.value.data = data([{ at: '2026-12-21T09:03:00Z', users: 0, signed_out: 2 }]);
    state.value.dataUpdatedAt = Date.parse('2026-12-21T09:10:00Z');
    renderDay();
    expect(screen.queryByText(/signed-out devices at most/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Signed-out devices were not counted/)).not.toBeInTheDocument();
  });

  it('says a day with no counts was not recorded, not that it was zero', () => {
    state.value.data = data([]);
    renderDay();
    expect(screen.getByText(/no count was recorded on Mon, Dec 21/)).toBeInTheDocument();
  });

  it('says the read failed and shows no number', () => {
    state.value = { isLoading: false, error: new Error('x'), refetch: vi.fn(), dataUpdatedAt: 0 };
    renderDay();
    expect(screen.getByText(/Couldn.t read this day.s counts/)).toBeInTheDocument();
    expect(screen.queryByText(/peak on/)).not.toBeInTheDocument();
  });

  it('asks for the previous day, and will not go past today', () => {
    renderDay();
    expect(screen.getByRole('button', { name: 'Next day' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Previous day' }));
    expect(onDay).toHaveBeenCalledWith('2026-12-20');
  });
});
