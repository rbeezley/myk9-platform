import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { createTestQueryClient, render } from '@/test/utils/testUtils';
import { ClubSetupChecklist } from '../ClubSetupChecklist';

const harness = vi.hoisted(() => ({
  online: true,
  managers: vi.fn(),
  members: vi.fn(),
}));

vi.mock('@/services/database/club-memberships', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/database/club-memberships')>()),
  getClubShowManagers: (...args: unknown[]) => harness.managers(...args),
  getClubMembers: (...args: unknown[]) => harness.members(...args),
}));

vi.mock('@/hooks/useNetworkStatus', () => ({ useIsOnline: () => harness.online }));

beforeEach(() => {
  harness.online = true;
  harness.managers.mockReset();
  harness.members.mockReset();
});

describe('ClubSetupChecklist (MYK9-2911)', () => {
  it('links the unticked lines to the Members tab', async () => {
    harness.managers.mockResolvedValue([]);
    harness.members.mockResolvedValue([]);
    render(<ClubSetupChecklist clubId="club-1" />);

    expect(await screen.findByRole('link', { name: 'Appoint a show secretary.' })).toHaveAttribute(
      'href',
      '/clubs/club-1?tab=members'
    );
    expect(screen.getByRole('link', { name: 'Add your members.' })).toHaveAttribute(
      'href',
      '/clubs/club-1?tab=members'
    );
  });

  it('ticks a secretary that is appointed and drops its link', async () => {
    harness.managers.mockResolvedValue([{ personId: 'p1' }]);
    harness.members.mockResolvedValue([]);
    render(<ClubSetupChecklist clubId="club-1" />);

    expect(await screen.findByText('A show secretary is appointed.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Appoint a show secretary.' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Add your members.' })).toBeInTheDocument();
  });

  it('shows nothing when a lookup fails, never a wrong tick', async () => {
    harness.managers.mockRejectedValue(new Error('offline'));
    harness.members.mockResolvedValue([]);
    render(<ClubSetupChecklist clubId="club-1" />);

    await waitFor(() => expect(harness.managers).toHaveBeenCalled());
    expect(screen.queryByTestId('club-setup-checklist')).toBeNull();
  });

  it('hides cached ticks when a refresh fails after a successful load', async () => {
    harness.managers.mockResolvedValueOnce([{ personId: 'p1' }]);
    harness.members.mockResolvedValue([]);
    const queryClient = createTestQueryClient();
    render(<ClubSetupChecklist clubId="club-1" />, { queryClient });
    expect(await screen.findByText('A show secretary is appointed.')).toBeInTheDocument();

    harness.managers.mockRejectedValue(new Error('network'));
    await queryClient.refetchQueries({ queryKey: ['club-show-managers', 'club-1'] });

    await waitFor(() => expect(screen.queryByTestId('club-setup-checklist')).toBeNull());
  });

  it('hides ticks while offline, and while a refresh is still in flight', async () => {
    harness.managers.mockResolvedValue([{ personId: 'p1' }]);
    harness.members.mockResolvedValue([]);
    const queryClient = createTestQueryClient();
    const view = render(<ClubSetupChecklist clubId="club-1" />, { queryClient });
    expect(await screen.findByText('A show secretary is appointed.')).toBeInTheDocument();

    harness.online = false;
    view.rerender(<ClubSetupChecklist clubId="club-1" />);
    await waitFor(() => expect(screen.queryByTestId('club-setup-checklist')).toBeNull());

    harness.online = true;
    harness.managers.mockReturnValue(new Promise(() => {}));
    void queryClient.refetchQueries({ queryKey: ['club-show-managers', 'club-1'] });
    view.rerender(<ClubSetupChecklist clubId="club-1" />);
    await waitFor(() => expect(screen.queryByTestId('club-setup-checklist')).toBeNull());
  });
});
