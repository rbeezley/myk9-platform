import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@/test/utils/testUtils';
import { FollowedClubShowsView } from './NoUpcomingEntriesSection';
import type { FollowedClubShow } from './followedClubShows';

const EMPTY = { openNow: [], openingSoon: [] };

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
        showsKnown
        savedSearchLink={null}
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
    render(
      <FollowedClubShowsView followsClubs={false} showsKnown savedSearchLink={null} lists={EMPTY} />
    );
    expect(screen.getByText(/Follow a club from its page/)).toBeInTheDocument();
  });

  it('says so when followed clubs have nothing open', () => {
    render(<FollowedClubShowsView followsClubs showsKnown savedSearchLink={null} lists={EMPTY} />);
    expect(screen.getByText(/None of the clubs you follow/)).toBeInTheDocument();
  });

  it('claims nothing about clubs while they are unknown', () => {
    render(
      <FollowedClubShowsView followsClubs={null} showsKnown savedSearchLink={null} lists={EMPTY} />
    );
    expect(screen.queryByText(/Follow a club|None of the clubs/)).not.toBeInTheDocument();
  });
  it('says nothing about followed clubs until the shows list has loaded', () => {
    render(
      <FollowedClubShowsView followsClubs showsKnown={false} savedSearchLink={null} lists={EMPTY} />
    );
    expect(screen.queryByText(/None of the clubs/)).not.toBeInTheDocument();
  });

  it('links to Find Shows with the saved search applied when there is one', () => {
    render(
      <FollowedClubShowsView
        followsClubs
        showsKnown
        savedSearchLink="/shows?entryStatus=open"
        lists={EMPTY}
      />
    );
    expect(
      screen.getByRole('link', { name: 'Use your saved search on Find Shows' })
    ).toHaveAttribute('href', '/shows?entryStatus=open');
  });

  it('under the first-run welcome, shows the lists or saved search alone, or nothing', () => {
    const { rerender } = render(
      <FollowedClubShowsView
        firstRun
        followsClubs
        showsKnown
        savedSearchLink={null}
        lists={EMPTY}
      />
    );
    expect(screen.queryByTestId('no-upcoming-entries')).not.toBeInTheDocument();
    rerender(
      <FollowedClubShowsView
        firstRun
        followsClubs
        showsKnown
        savedSearchLink={null}
        lists={{ openNow: [row('a', 'Entries close Feb 20, 2027 at 11:59 PM')], openingSoon: [] }}
      />
    );
    expect(screen.getByRole('region', { name: 'Find your next show' })).toBeInTheDocument();
    expect(screen.queryByText('You have no upcoming entries.')).not.toBeInTheDocument();
  });
  it('keeps the saved search under the first-run welcome when no followed club has a show', () => {
    render(
      <FollowedClubShowsView
        firstRun
        followsClubs={false}
        showsKnown
        savedSearchLink="/shows?entryStatus=open"
        lists={EMPTY}
      />
    );
    expect(
      screen.getByRole('link', { name: 'Use your saved search on Find Shows' })
    ).toBeInTheDocument();
    expect(screen.queryByText(/Follow a club/)).not.toBeInTheDocument();
  });
});
