import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import type { PresenceSummary } from '@/features/admin-system-health/usePresenceSummary';

const state = vi.hoisted(() => ({
  value: {} as { data?: PresenceSummary; isLoading: boolean; error: unknown; refetch: () => void },
}));
vi.mock('@/features/admin-system-health/usePresenceSummary', () => ({
  usePresenceSummary: () => state.value,
}));
// The day chart has its own tests (ActiveUsersDay.test.tsx).
vi.mock('./ActiveUsersDay', () => ({ ActiveUsersDay: () => null }));

import { ActiveUsersCard } from './ActiveUsersCard';

describe('ActiveUsersCard', () => {
  beforeEach(() => {
    state.value = {
      data: { active_now: 0, days: [], shows: [] },
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    };
  });

  const openLists = () =>
    fireEvent.click(screen.getByRole('button', { name: /Compare days and shows/ }));

  it('says nothing is recorded yet instead of an empty table', () => {
    render(<ActiveUsersCard />);
    openLists();
    expect(screen.getByText(/No activity recorded yet/)).toBeInTheDocument();
    expect(screen.getByText(/No show has recorded activity yet/)).toBeInTheDocument();
  });

  it('lists upcoming shows with people entered, without opening the lists', () => {
    state.value.data = {
      active_now: 0,
      days: [],
      shows: [],
      upcoming: [
        {
          show_id: 'u1',
          name: 'March Trial',
          start_date: '2027-03-13',
          entries_closed: true,
          entered_people: 51,
        },
      ],
    };
    render(<ActiveUsersCard />);
    expect(screen.getByText('March Trial')).toBeInTheDocument();
    expect(screen.getByText('51 people')).toBeInTheDocument();
    expect(screen.getByText(/Sat, Mar 13 · entries closed/)).toBeInTheDocument();
  });

  it('says the read failed rather than showing zero online', () => {
    state.value = { isLoading: false, error: new Error('boom'), refetch: vi.fn() };
    render(<ActiveUsersCard />);
    expect(screen.getByText(/Couldn.t read the active-user counts/)).toBeInTheDocument();
    expect(screen.queryByText('online now')).not.toBeInTheDocument();
  });

  it('shows online now, the daily peak and peak against people entered per show', () => {
    state.value.data = {
      active_now: 12,
      days: [{ day: '2026-12-13', peak_users: 40, peak_at: '2026-12-13T18:00:00Z' }],
      shows: [
        {
          show_id: 's1',
          name: 'Topeka Trial',
          start_date: '2026-12-13',
          end_date: '2026-12-14',
          peak_users: 50,
          peak_at: '2026-12-13T18:00:00Z',
          entered_people: 100,
        },
      ],
    };
    render(<ActiveUsersCard />);
    openLists();
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Sun, Dec 13/ })).toBeInTheDocument();
    expect(
      screen.getByText(/100 people entered, up to 50 online at once \(50% of entered\)/)
    ).toBeInTheDocument();
  });
});
