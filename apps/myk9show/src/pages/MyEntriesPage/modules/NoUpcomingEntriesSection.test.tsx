import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@/test/utils/testUtils';
import { FollowedClubShowsView } from './NoUpcomingEntriesSection';
import type { FollowedClubShow } from './followedClubShows';

const row = (id: string, window: string): FollowedClubShow => ({
  showId: id,
  showName: `Show ${id}`,
  details: 'Heartland Scent Work Club · Sat, Mar 6 · Kansas City, MO',
  window,
});

describe('FollowedClubShowsView (MYK9-3294 phase 6)', () => {
  it('says there are no upcoming entries, then lists open and opening-soon shows with links', () => {
    render(
      <FollowedClubShowsView
        followsClubs
        lists={{
          openNow: [row('a', 'Entries close Feb 20, 2027 at 11:59 PM')],
          openingSoon: [row('b', 'Entries open Feb 1, 2027 at 8:00 AM')],
        }}
      />
    );
    const section = screen.getByRole('region', { name: 'You have no upcoming entries.' });
    expect(within(section).getByText('Open now at clubs you follow')).toBeInTheDocument();
    expect(within(section).getByText('Opening soon at clubs you follow')).toBeInTheDocument();
    expect(within(section).getByRole('link', { name: 'View Show a' })).toHaveAttribute(
      'href',
      '/shows/a'
    );
    expect(within(section).getByText('Entries open Feb 1, 2027 at 8:00 AM')).toBeInTheDocument();
  });

  it('points to following a club when the exhibitor follows none', () => {
    render(<FollowedClubShowsView followsClubs={false} lists={{ openNow: [], openingSoon: [] }} />);
    expect(screen.getByText(/Follow a club from its page/)).toBeInTheDocument();
  });

  it('says so when followed clubs have nothing open', () => {
    render(<FollowedClubShowsView followsClubs lists={{ openNow: [], openingSoon: [] }} />);
    expect(screen.getByText(/None of the clubs you follow/)).toBeInTheDocument();
  });

  it('claims nothing about clubs while they are unknown', () => {
    render(<FollowedClubShowsView followsClubs={null} lists={{ openNow: [], openingSoon: [] }} />);
    expect(screen.queryByText(/Follow a club|None of the clubs/)).not.toBeInTheDocument();
  });
});
