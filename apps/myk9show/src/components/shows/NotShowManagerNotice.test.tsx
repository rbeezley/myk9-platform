import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LegacySecretaryShowRedirect } from '@/routes/showRouteRedirects';
import { render } from '@/test/utils/testUtils';
import { NotShowManagerNotice } from './NotShowManagerNotice';

const signOut = vi.fn();
const getUserRoles = vi.fn(() => ['secretary']);
const resolveSignOutWarning = vi.hoisted(() => vi.fn());

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    user: { id: 'u1', email: 'jordan@example.com' },
    signOut,
    getUserRoles,
  }),
}));
vi.mock('@/context/AuthContext', () => ({
  AuthProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock('@/hooks/useGlobalSyncStatus', () => ({
  useGlobalSyncStatus: () => ({ status: 'idle' }),
}));
vi.mock('@/hooks/useNetworkStatus', () => ({
  useNetworkStatus: () => ({ isOnline: true }),
}));
vi.mock('@/components/layout/signOutWarning', () => ({
  resolveSignOutWarning: (...args: unknown[]) => resolveSignOutWarning(...args),
}));

function renderAt(path: string, visible = true) {
  return render(
    <Routes>
      <Route path="/secretary/shows/:showId/*" element={<LegacySecretaryShowRedirect />} />
      <Route path="/shows/:id/*" element={<NotShowManagerNotice visible={visible} />} />
    </Routes>,
    { initialRoute: path }
  );
}

describe('NotShowManagerNotice', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resolveSignOutWarning.mockResolvedValue(null);
  });

  it('names the signed-in account and says it does not manage the show after a secretary link redirect', () => {
    renderAt('/secretary/shows/show-1/results');

    expect(screen.getByRole('alert')).toHaveTextContent('You are signed in as jordan@example.com');
    expect(screen.getByRole('alert')).toHaveTextContent('does not manage this show');
    expect(screen.getByRole('alert')).not.toHaveTextContent('public page');
  });

  it('signs out when Switch account is chosen and nothing is unsent', async () => {
    renderAt('/secretary/shows/show-1');

    await userEvent.click(screen.getByRole('button', { name: 'Switch account' }));

    await waitFor(() => expect(signOut).toHaveBeenCalledTimes(1));
    expect(signOut).toHaveBeenCalledWith('/sign-in?redirectTo=%2Fshows%2Fshow-1');
    expect(resolveSignOutWarning).toHaveBeenCalledWith({
      isOffline: false,
      roles: ['secretary'],
    });
  });

  it('does not sign out before confirming when the guard has a warning', async () => {
    resolveSignOutWarning.mockResolvedValue({ mode: 'staff-online', unsent: null });
    renderAt('/secretary/shows/show-1');

    await userEvent.click(screen.getByRole('button', { name: 'Switch account' }));

    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
    expect(signOut).not.toHaveBeenCalled();
  });

  it('shows nothing for a manager of the show', () => {
    renderAt('/secretary/shows/show-1', false);

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows nothing when the public page was opened directly', () => {
    render(
      <Routes>
        <Route path="/shows/:id/*" element={<NotShowManagerNotice visible />} />
      </Routes>,
      { initialRoute: '/shows/show-1' }
    );

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
