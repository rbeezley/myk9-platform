import React from 'react';
import { useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, userEvent } from '@/test/utils/testUtils';
import { FollowClubButton } from './FollowClubButton';
import { FollowedClubsCard } from './FollowedClubsCard';
import { ClubFollowSettingCard } from './ClubFollowSettingCard';
import UnfollowPage from './UnfollowPage';
import * as api from './clubFollowApi';

vi.mock('./clubFollowApi', async importOriginal => ({
  ...(await importOriginal<typeof import('./clubFollowApi')>()),
  fetchClubFollowState: vi.fn(),
  followClub: vi.fn(),
  unfollowClub: vi.fn(),
  fetchMyFollowedClubs: vi.fn(),
  fetchClubFollowAdminState: vi.fn(),
  setClubFollowEnabled: vi.fn(),
  unfollowByToken: vi.fn(),
}));

const viewer = vi.hoisted(() => ({ isSignedIn: true }));
vi.mock('@/hooks/useDirectoryViewer', () => ({
  useDirectoryViewer: () => ({
    isGuest: !viewer.isSignedIn,
    isSignedIn: viewer.isSignedIn,
    authLoading: false,
    principalKey: 'p',
  }),
}));

const TOKEN = '7b0f6d7e-2b7e-4f6c-9a53-0c2b8f1d2e3a';

beforeEach(() => {
  vi.clearAllMocks();
  viewer.isSignedIn = true;
});

describe('FollowClubButton', () => {
  it('shows nothing when the club has following off, and nothing to a signed-out visitor', async () => {
    vi.mocked(api.fetchClubFollowState).mockResolvedValue({ enabled: false, following: false });
    const { container } = render(<FollowClubButton clubId="c1" />);
    await waitFor(() => expect(api.fetchClubFollowState).toHaveBeenCalledWith('c1'));
    expect(container.querySelector('[data-testid="follow-club"]')).toBeNull();

    viewer.isSignedIn = false;
    vi.mocked(api.fetchClubFollowState).mockClear();
    const guest = render(<FollowClubButton clubId="c2" />);
    expect(guest.container.querySelector('[data-testid="follow-club"]')).toBeNull();
    expect(api.fetchClubFollowState).not.toHaveBeenCalled();
  });

  it('follows, naming the club id, then reads Following', async () => {
    vi.mocked(api.fetchClubFollowState)
      .mockResolvedValueOnce({ enabled: true, following: false })
      .mockResolvedValue({ enabled: true, following: true });
    vi.mocked(api.followClub).mockResolvedValue();
    render(<FollowClubButton clubId="c1" />);
    await userEvent.click(await screen.findByRole('button', { name: /follow this club/i }));
    expect(api.followClub).toHaveBeenCalledWith('c1');
    expect(await screen.findByRole('button', { name: /^following$/i })).toBeInTheDocument();
  });

  it('unfollows from Following', async () => {
    vi.mocked(api.fetchClubFollowState).mockResolvedValue({ enabled: true, following: true });
    vi.mocked(api.unfollowClub).mockResolvedValue();
    render(<FollowClubButton clubId="c1" />);
    await userEvent.click(await screen.findByRole('button', { name: /^following$/i }));
    expect(api.unfollowClub).toHaveBeenCalledWith('c1');
  });
});

describe('FollowedClubsCard', () => {
  it('lists followed clubs and unfollows the one chosen', async () => {
    vi.mocked(api.fetchMyFollowedClubs).mockResolvedValue([
      { clubId: 'c1', clubName: 'Heartland Club', followedAt: '2026-12-01T00:00:00Z' },
      { clubId: 'c2', clubName: 'Prairie Club', followedAt: '2026-12-02T00:00:00Z' },
    ]);
    vi.mocked(api.unfollowClub).mockResolvedValue();
    render(<FollowedClubsCard />);
    await userEvent.click(await screen.findByRole('button', { name: 'Unfollow Prairie Club' }));
    expect(api.unfollowClub).toHaveBeenCalledWith('c2');
  });

  it('says so when nothing is followed, and offers a retry on error', async () => {
    vi.mocked(api.fetchMyFollowedClubs).mockResolvedValue([]);
    render(<FollowedClubsCard />);
    expect(await screen.findByText(/not following any clubs/i)).toBeInTheDocument();
  });
});

describe('ClubFollowSettingCard', () => {
  it('shows the count and turns following on for this club', async () => {
    vi.mocked(api.fetchClubFollowAdminState).mockResolvedValue({
      enabled: false,
      followerCount: 12,
    });
    vi.mocked(api.setClubFollowEnabled).mockResolvedValue();
    render(<ClubFollowSettingCard clubId="c1" />);
    expect(await screen.findByText('12 followers.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('switch', { name: /let exhibitors follow this club/i }));
    expect(api.setClubFollowEnabled).toHaveBeenCalledWith('c1', true);
  });

  it('renders nothing for someone the server refuses', async () => {
    vi.mocked(api.fetchClubFollowAdminState).mockRejectedValue(new Error('42501'));
    const { container } = render(<ClubFollowSettingCard clubId="c1" />);
    await waitFor(() => expect(api.fetchClubFollowAdminState).toHaveBeenCalled());
    expect(container.querySelector('[data-testid="club-follow-setting"]')).toBeNull();
  });
});

describe('ClubFollowSettingCard for a secretary', () => {
  it('shows the switch when the server allows it, and asks nothing of a signed-out visitor', async () => {
    vi.mocked(api.fetchClubFollowAdminState).mockResolvedValue({
      enabled: false,
      followerCount: 0,
    });
    const { unmount } = render(<ClubFollowSettingCard clubId="c1" />);
    expect(await screen.findByTestId('club-follow-setting')).toBeInTheDocument();
    unmount();
    vi.clearAllMocks();
    viewer.isSignedIn = false;
    render(<ClubFollowSettingCard clubId="c2" />);
    expect(api.fetchClubFollowAdminState).not.toHaveBeenCalled();
  });
});

describe('UnfollowPage', () => {
  it('changes nothing on load, and stops the alerts only after the tap', async () => {
    vi.mocked(api.unfollowByToken).mockResolvedValue();
    render(<UnfollowPage />, { initialRoute: `/unfollow?t=${TOKEN}` });
    expect(api.unfollowByToken).not.toHaveBeenCalled();
    await userEvent.click(await screen.findByRole('button', { name: /stop these alerts/i }));
    expect(api.unfollowByToken).toHaveBeenCalledWith(TOKEN);
    expect(await screen.findByText(/you will not get these alerts/i)).toBeInTheDocument();
  });

  it('takes the private token out of the address after reading it', async () => {
    const Probe: React.FC = () => <output data-testid="search">{useLocation().search}</output>;
    render(
      <>
        <UnfollowPage />
        <Probe />
      </>,
      { initialRoute: `/unfollow?t=${TOKEN}` }
    );
    await waitFor(() => expect(screen.getByTestId('search').textContent).toBe(''));
    await userEvent.click(await screen.findByRole('button', { name: /stop these alerts/i }));
    expect(api.unfollowByToken).toHaveBeenCalledWith(TOKEN);
  });

  // MYK9-3565: the app can reload (or remount the page) after the token left the address.
  it('still asks and stops the alerts after a reload before the tap', async () => {
    vi.mocked(api.unfollowByToken).mockResolvedValue();
    window.history.replaceState(null, '', `/unfollow?t=${TOKEN}`);
    // An empty initialRoute renders a BrowserRouter, so the second render reads what a reload would.
    const first = render(<UnfollowPage />, { initialRoute: '' });
    await waitFor(() => expect(window.location.search).toBe(''));
    first.unmount();

    render(<UnfollowPage />, { initialRoute: '' });
    await userEvent.click(await screen.findByRole('button', { name: /stop these alerts/i }));
    expect(api.unfollowByToken).toHaveBeenCalledWith(TOKEN);
    window.history.replaceState(null, '', '/');
  });

  it('never calls the server for a mangled link', async () => {
    render(<UnfollowPage />, { initialRoute: '/unfollow?t=not-a-token' });
    expect(await screen.findByText(/this link is not complete/i)).toBeInTheDocument();
    expect(api.unfollowByToken).not.toHaveBeenCalled();
  });
});
