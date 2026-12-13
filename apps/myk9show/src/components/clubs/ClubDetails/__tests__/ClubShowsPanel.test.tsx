import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { useSearchParams } from 'react-router-dom';
import { render } from '@/test/utils/testUtils';
import { ClubShowsPanel } from '../ClubShowsPanel';
import type { ClubShow } from '../types';

const show = (id: string, name: string): ClubShow => ({
  id,
  name,
  date: '2030-01-17',
  location: 'Topeka, KS',
  description: '',
});
const upcoming = [show('u1', 'Winter Trial'), show('u2', 'Spring Trial')];
const past = [show('p1', 'Autumn Trial')];
function UrlProbe() {
  const [params] = useSearchParams();
  return <output data-testid="url-params">{params.toString()}</output>;
}

const base = {
  status: 'ready' as const,
  onRetry: vi.fn(),
  onViewShowDetails: vi.fn(),
  onRegisterForShow: vi.fn(),
};

describe('ClubShowsPanel (MYK9-3003)', () => {
  it('shows counts in the toggle, Upcoming first, and Add show as the one action', async () => {
    const onAddShow = vi.fn();
    const { user } = render(
      <ClubShowsPanel {...base} upcomingShows={upcoming} pastShows={past} onAddShow={onAddShow} />
    );

    expect(screen.getByRole('button', { name: 'Upcoming (2)' })).toHaveAttribute(
      'aria-current',
      'true'
    );
    expect(screen.getByRole('button', { name: 'Past (1)' })).not.toHaveAttribute('aria-current');
    expect(screen.getByText('Winter Trial')).toBeInTheDocument();
    expect(screen.queryByText('Autumn Trial')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Add show' }));
    expect(onAddShow).toHaveBeenCalledTimes(1);
  });

  it('switches to Past and back', async () => {
    const { user } = render(<ClubShowsPanel {...base} upcomingShows={upcoming} pastShows={past} />);

    await user.click(screen.getByRole('button', { name: 'Past (1)' }));
    expect(screen.getByText('Autumn Trial')).toBeInTheDocument();
    expect(screen.queryByText('Winter Trial')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Upcoming (2)' }));
    expect(screen.getByText('Winter Trial')).toBeInTheDocument();
  });

  it('has no Add show button for a viewer who cannot create shows', () => {
    render(<ClubShowsPanel {...base} upcomingShows={upcoming} pastShows={past} />);
    expect(screen.queryByRole('button', { name: /add show/i })).not.toBeInTheDocument();
  });

  it('opens on Past for an old ?tab=past link, and choosing Upcoming clears it', async () => {
    const { user } = render(
      <>
        <ClubShowsPanel {...base} upcomingShows={upcoming} pastShows={past} />
        <UrlProbe />
      </>,
      { initialRoute: '/clubs/c1?tab=past' }
    );
    expect(screen.getByText('Autumn Trial')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Upcoming (2)' }));
    expect(screen.getByText('Winter Trial')).toBeInTheDocument();
    expect(screen.getByTestId('url-params')).toHaveTextContent('');
  });

  // Codex review of #5212: Back from a show must return to the same list.
  it('keeps the chosen list in the URL so a remount (Back) returns to it', async () => {
    const first = render(
      <>
        <ClubShowsPanel {...base} upcomingShows={upcoming} pastShows={past} />
        <UrlProbe />
      </>,
      { initialRoute: '/clubs/c1' }
    );
    await first.user.click(screen.getByRole('button', { name: 'Past (1)' }));
    expect(screen.getByTestId('url-params')).toHaveTextContent('list=past');
    first.unmount();

    render(<ClubShowsPanel {...base} upcomingShows={upcoming} pastShows={past} />, {
      initialRoute: '/clubs/c1?list=past',
    });
    expect(screen.getByText('Autumn Trial')).toBeInTheDocument();
  });

  it('keeps Past one tap away when only past shows exist', () => {
    render(<ClubShowsPanel {...base} upcomingShows={[]} pastShows={past} onAddShow={vi.fn()} />);
    expect(screen.getByText(/no upcoming shows/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Past (1)' })).toBeInTheDocument();
  });

  it('shows one invitation and no toggle for a club that never had a show', () => {
    render(<ClubShowsPanel {...base} upcomingShows={[]} pastShows={[]} onAddShow={vi.fn()} />);
    expect(screen.getByText('Create your first show')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Add show' })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /^Upcoming \(/ })).not.toBeInTheDocument();
  });

  it('shows no counts and no empty message while the list is unsettled', () => {
    render(<ClubShowsPanel {...base} status="loading" upcomingShows={[]} pastShows={[]} />);
    expect(screen.queryByRole('button', { name: /^Upcoming \(/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Create your first show')).not.toBeInTheDocument();
  });
});
