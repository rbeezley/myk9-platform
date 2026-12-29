import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { ClubShowsPanel } from '../ClubShowsPanel';
import type { ClubShow } from '../types';

const show = (id: string, date: string, endDate: string): ClubShow => ({
  id,
  name: id,
  date,
  endDate,
  location: 'Topeka, KS',
  description: '',
});

const base = {
  status: 'ready' as const,
  onRetry: vi.fn(),
  onViewShowDetails: vi.fn(),
  onRegisterForShow: vi.fn(),
};

describe('club page show dates (MYK9-3742)', () => {
  it.each([
    ['2030-02-09', '2030-02-09', 'Feb 9, 2030'],
    ['2030-02-09', '2030-02-10', 'Feb 9–10, 2030'],
    ['2030-02-28', '2030-03-01', 'Feb 28, 2030 – Mar 1, 2030'],
  ])('shows %s to %s as "%s" on Upcoming and Past cards', async (start, end, expected) => {
    const { user } = render(
      <ClubShowsPanel
        {...base}
        upcomingShows={[show('Next Trial', start, end)]}
        pastShows={[show('Last Trial', start, end)]}
      />
    );

    expect(screen.getByText(expected)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Past (1)' }));
    expect(screen.getByText('Last Trial')).toBeInTheDocument();
    expect(screen.getByText(expected)).toBeInTheDocument();
  });
});
