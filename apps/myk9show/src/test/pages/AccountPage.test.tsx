import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useLocation } from 'react-router-dom';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { render as renderWithProviders } from '@/test/utils/testUtils';
import AccountPage from '@/pages/AccountPage';
import { logger } from '@/services/LoggingService';
import { UserRole } from '@/types/auth-types';
import { NEEDS_CONNECTION_MESSAGE } from '@/hooks/useUserPreferences';

const mockForm = {
  personId: 'p-1',
  person: { id: 'p-1', firstName: 'Jane', lastName: 'Doe', profileImage: null },
  email: 'jane@example.com',
  values: {
    firstName: 'Jane',
    lastName: 'Doe',
    phone: '',
    streetAddress: '',
    city: '',
    state: '',
    zipCode: '',
    // MYK9-570: the junior handler inputs render from these.
    dateOfBirth: '',
    juniorHandlerNumbers: {},
  },
  errors: {},
  setValue: vi.fn(),
  save: vi.fn(),
  reset: vi.fn(),
  isDirty: false,
  saving: false,
};

vi.mock('@/hooks/useProfileForm', () => ({
  useProfileForm: () => mockForm,
}));

const mockToastSuccess = vi.fn();
vi.mock('sonner', () => ({
  toast: { success: (...args: unknown[]) => mockToastSuccess(...args), error: vi.fn() },
}));

vi.mock('@/hooks/useAvatarUpload', () => ({
  useAvatarUpload: () => ({ upload: vi.fn(), uploading: false }),
}));

vi.mock('@/hooks/useUsers', () => ({
  useUpdatePerson: () => ({ mutate: vi.fn() }),
}));

const mockSignOut = vi.fn().mockResolvedValue(undefined);
let mockAuthUserId = 'u-1';
const STAFF_ROLES = [UserRole.SECRETARY, UserRole.STEWARD, UserRole.EXHIBITOR];
const mockGetUserRoles = vi.fn<() => UserRole[]>(() => STAFF_ROLES);
let mockRbacUserRoles: Array<{
  role: { name: string };
  scope_type?: string;
  scope_id?: string | null;
  is_active?: boolean;
}> = [];
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    signOut: mockSignOut,
    user: { id: mockAuthUserId },
    getUserRoles: mockGetUserRoles,
    rbacUserRoles: mockRbacUserRoles,
  }),
}));

let mockClubs: Array<{ id: string; name: string }> = [];
vi.mock('@/hooks/queries/useClubsDatabase', () => ({
  useClubsQuery: () => ({ data: mockClubs }),
}));

const mockDeleteUser = vi.fn();
vi.mock('@/services/database/users/reads', () => ({
  deleteUser: (...args: unknown[]) => mockDeleteUser(...args),
}));

const mockRevokeSelfAuthIdentity = vi.fn().mockResolvedValue({ revoked: true, error: null });
vi.mock('@/services/auth/revokeSelfAuthIdentity', () => ({
  revokeSelfAuthIdentity: () => mockRevokeSelfAuthIdentity(),
}));

vi.mock('@/hooks/useAuthUser', () => ({
  useAuthUser: () => ({ id: 'u-1', email: 'jane@example.com' }),
}));

const mockResetToDefaults = vi.fn();
vi.mock('@/hooks/useUserPreferences', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/useUserPreferences')>()),
  useUserPreferences: () => ({
    preferences: null,
    loading: false,
    updatePreferences: vi.fn().mockResolvedValue(undefined),
    resetToDefaults: (...args: unknown[]) => mockResetToDefaults(...args),
  }),
}));

let mockOnline = true;
vi.mock('@/lib/networkUtils', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/networkUtils')>()),
  useOnlineStatus: () => mockOnline,
}));
vi.mock('@/hooks/useTheme', () => ({
  useTheme: () => ({ mode: 'light', setThemeMode: vi.fn() }),
}));

// Stub heavy preference sub-components
vi.mock('@/components/preferences/ThemeSelector', () => ({
  ThemeSelector: () => <div data-testid="theme-selector" />,
}));
vi.mock('@/components/notifications/NotificationSettings', () => ({
  NotificationSettings: () => <div data-testid="notification-settings" />,
}));
vi.mock('@/components/preferences/SecuritySettings', () => ({
  SecuritySettings: () => <div data-testid="security-settings" />,
}));
vi.mock('@/components/preferences/DataSettings', () => ({
  DataSettings: () => <div data-testid="data-settings" />,
}));
vi.mock('@/components/preferences/InstallAppSettings', () => ({
  InstallAppSettings: () => <div data-testid="install-settings" />,
}));
// BillingSection reuses SubscriptionManager (Stripe/supabase) + profile hooks;
// stub them so the account-page test stays lightweight.
vi.mock('@/components/subscription/SubscriptionManager', () => ({
  SubscriptionManager: () => <div data-testid="subscription-manager" />,
}));
vi.mock('@/hooks/useSubscriptionGate', () => ({
  // Paid mode, known (MYK9-2598): Plan & billing shows only once the switch is known off.
  useSubscriptionGate: () => ({ isEarlyAdopter: false, premiumIncluded: false }),
}));
vi.mock('@/hooks/useExhibitorProfile', () => ({
  useExhibitorProfile: () => ({ profile: null }),
}));

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname + location.search}</output>;
}

describe('AccountPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mockOnline = true;
    mockAuthUserId = 'u-1';
    mockForm.isDirty = false;
    mockForm.saving = false;
    mockRbacUserRoles = [];
    mockClubs = [];
    mockGetUserRoles.mockImplementation(() => STAFF_ROLES);
    mockResetToDefaults.mockResolvedValue(undefined);
  });

  const render = (initialRoute = '/account') =>
    renderWithProviders(<AccountPage />, { initialRoute });

  // MYK9-1545: device settings open offline; server-backed sections say so.
  it('offline keeps Appearance and Notifications usable', () => {
    mockOnline = false;
    render('/account?section=appearance');
    expect(screen.getByTestId('theme-selector')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }));
    expect(screen.getByTestId('notification-settings')).toBeInTheDocument();
    expect(screen.queryByTestId('account-needs-connection')).not.toBeInTheDocument();
  });

  it('offline says server-backed sections need a connection instead of rendering a form', () => {
    mockOnline = false;
    render();
    expect(screen.getByTestId('account-needs-connection')).toHaveTextContent('Needs a connection');
    expect(screen.queryByText('Personal information')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Security' }));
    expect(screen.getByTestId('account-needs-connection')).toBeInTheDocument();
    expect(screen.queryByTestId('security-settings')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Reset all settings/ })).toBeDisabled();
  });

  it('renders the page heading', () => {
    render();
    expect(screen.getByRole('heading', { name: /account/i })).toBeInTheDocument();
  });

  it('shows all nav group labels', () => {
    render();
    // Group labels are <p> elements — some share text with nav items, so query by role-less text
    expect(screen.getByText('Your account')).toBeInTheDocument();
    expect(screen.getByText('Display')).toBeInTheDocument();
    // 'Notifications' appears as both group label and nav item — verify at least 2 occurrences
    expect(screen.getAllByText('Notifications').length).toBeGreaterThanOrEqual(2);
    // 'Security' appears as both group label and nav item — verify at least 2 occurrences
    expect(screen.getAllByText('Security').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('Advanced settings')).toBeInTheDocument();
  });

  it('shows all nav items', () => {
    render();
    [
      'Profile',
      'Plan & billing',
      'Appearance',
      'Notifications',
      'Security',
      'Storage',
      'Install app',
      'Delete account',
    ].forEach(label => expect(screen.getByRole('button', { name: label })).toBeInTheDocument());
  });

  it('opens the Plan & billing section from the section query param', () => {
    render('/account?section=billing');
    expect(screen.getByTestId('subscription-manager')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Plan & billing' })).toHaveAttribute(
      'aria-current',
      'page'
    );
  });

  it('defaults to the Profile section', () => {
    render();
    expect(screen.getByText('Profile photo')).toBeInTheDocument();
    expect(screen.getByText('Personal information')).toBeInTheDocument();
  });

  // MYK9-1010: an AKC class sends the exhibitor here to add a missing street
  // address, so the Profile section must have somewhere to type it.
  it('edits the street address in the Profile section', () => {
    render();
    const street = screen.getByRole('textbox', { name: 'Street address' });
    fireEvent.change(street, { target: { value: '9 Oak Ave' } });
    expect(mockForm.setValue).toHaveBeenCalledWith('streetAddress', '9 Oak Ave');
  });

  // MYK9-862 removed the sidebar's "Request additional access" shortcut in
  // favor of this Account settings entry point — it is now the only path to
  // /request-access, so it needs its own coverage.
  it('links to /request-access from the Profile section', () => {
    render();
    expect(screen.getByRole('link', { name: 'Request additional access' })).toHaveAttribute(
      'href',
      '/request-access'
    );
  });

  // MYK9-1237 / MYK9-2868: one combined card, last on the page, request above roles.
  it('puts the combined access and roles card last, request before roles', () => {
    render();
    const title = screen.getByText('Additional Access Request');
    expect(screen.queryByText('Need additional access?')).not.toBeInTheDocument();
    const follows = (a: Node, b: Node) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

    expect(follows(screen.getByText('Profile photo'), title)).toBe(true);
    expect(follows(screen.getByText('Personal information'), title)).toBe(true);

    const link = screen.getByRole('link', { name: 'Request additional access' });
    const rolesHeading = screen.getByText('Your roles');
    expect(follows(title, link)).toBe(true);
    expect(follows(link, rolesHeading)).toBe(true);
    expect(follows(screen.getByText('Profile photo'), rolesHeading)).toBe(true);
    // Same card: the title and the roles heading share one card container.
    const card = screen.getByTestId('account-access-roles-card');
    expect(card).toContainElement(title);
    expect(card).toContainElement(rolesHeading);
    expect(card).toContainElement(link);
  });

  // MYK9-2048: Account reaches the one place to ask for a club, the home page form.
  it('links to the home page form to add a club', () => {
    render();

    const card = screen.getByTestId('account-access-roles-card');
    const addClub = screen.getByRole('link', { name: "Your club isn't listed? Add your club" });
    expect(addClub).toHaveAttribute('href', '/?onboarding=true#get-started');
    expect(card).toContainElement(addClub);
  });

  it('shows the signed-in user roles as read-only information', () => {
    render();

    expect(screen.getByText('Your roles')).toBeInTheDocument();
    expect(screen.getByLabelText('Assigned roles')).toHaveTextContent('SecretaryStewardExhibitor');
    expect(
      screen.getByText('Roles are managed by your organization administrator.')
    ).toBeInTheDocument();
  });

  it('shows a club-scoped role with its club name, in plain words', () => {
    mockGetUserRoles.mockReturnValueOnce([UserRole.SECRETARY]);
    mockRbacUserRoles = [
      { role: { name: 'secretary' }, scope_type: 'club', scope_id: 'club-1', is_active: true },
    ];
    mockClubs = [{ id: 'club-1', name: 'WALK TEST Club' }];

    render();

    expect(screen.getByLabelText('Assigned roles')).toHaveTextContent('Secretary: WALK TEST Club');
  });

  it('falls back to the bare role label while the club lookup has not resolved yet', () => {
    mockGetUserRoles.mockReturnValueOnce([UserRole.SECRETARY]);
    mockRbacUserRoles = [
      { role: { name: 'secretary' }, scope_type: 'club', scope_id: 'club-1', is_active: true },
    ];
    mockClubs = [];

    render();

    expect(screen.getByLabelText('Assigned roles')).toHaveTextContent('Secretary');
  });

  it('opens the requested section from the section query param', () => {
    render('/account?section=notifications');
    expect(screen.getByTestId('notification-settings')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Notifications' })).toHaveAttribute(
      'aria-current',
      'page'
    );
  });

  it('switches to Appearance section and renders ThemeSelector', () => {
    render();
    fireEvent.click(screen.getByRole('button', { name: 'Appearance' }));
    expect(screen.getByTestId('theme-selector')).toBeInTheDocument();
  });

  it('switches to Notifications section', () => {
    render();
    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }));
    expect(screen.getByTestId('notification-settings')).toBeInTheDocument();
  });

  it('switches to Security section', () => {
    render();
    fireEvent.click(screen.getByRole('button', { name: 'Security' }));
    expect(screen.getByTestId('security-settings')).toBeInTheDocument();
  });

  it('switches to Storage section', () => {
    render();
    fireEvent.click(screen.getByRole('button', { name: 'Storage' }));
    expect(screen.getByTestId('data-settings')).toBeInTheDocument();
  });

  // MYK9-1818: Storage is a staff tool; an exhibitor-only account never sees it.
  it('hides Storage from an exhibitor-only account and still lists the other sections', () => {
    mockGetUserRoles.mockImplementation(() => [UserRole.EXHIBITOR]);
    render();
    expect(screen.queryByRole('button', { name: 'Storage' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Install app' })).toBeInTheDocument();
  });

  it('falls back to Profile when an exhibitor-only account deep links to Storage', () => {
    mockGetUserRoles.mockImplementation(() => [UserRole.EXHIBITOR]);
    render('/account?section=data');
    expect(screen.queryByTestId('data-settings')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Profile' })).toHaveAttribute('aria-current', 'page');
  });

  // Roles can arrive after the first render: Storage may show for a moment, and then the page
  // must fall back AND drop the section from the address.
  it('drops section=data from the URL once roles show an exhibitor-only account', async () => {
    mockGetUserRoles.mockImplementation(() => []);
    const view = renderWithProviders(
      <>
        <AccountPage />
        <LocationProbe />
      </>,
      { initialRoute: '/account?section=data' }
    );
    expect(screen.getByTestId('data-settings')).toBeInTheDocument();

    mockGetUserRoles.mockImplementation(() => [UserRole.EXHIBITOR]);
    view.rerender(
      <>
        <AccountPage />
        <LocationProbe />
      </>
    );

    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/account'));
    expect(screen.getByTestId('location').textContent).not.toContain('section=data');
    expect(screen.queryByTestId('data-settings')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Profile' })).toHaveAttribute('aria-current', 'page');
  });

  it('keeps Storage for a staff account that deep links to it', () => {
    render('/account?section=data');
    expect(screen.getByTestId('data-settings')).toBeInTheDocument();
  });

  it('switches to Install app section', () => {
    render();
    fireEvent.click(screen.getByRole('button', { name: 'Install app' }));
    expect(screen.getByTestId('install-settings')).toBeInTheDocument();
  });

  it('DeleteSection shows two-step confirm', () => {
    render();
    fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));
    expect(screen.getByText(/permanently delete your account/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /delete my account/i }));
    expect(screen.getByText(/are you sure/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /yes, delete account/i })).toBeInTheDocument();
  });

  it('DeleteSection cancel hides the confirm panel', () => {
    render();
    fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));
    fireEvent.click(screen.getByRole('button', { name: /delete my account/i }));
    fireEvent.click(screen.getByRole('button', { name: /cancel/i }));
    expect(screen.queryByText(/are you sure/i)).not.toBeInTheDocument();
  });

  it('DeleteSection keeps the destructive button disabled until exact confirmation text is typed', () => {
    render();
    fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));
    fireEvent.click(screen.getByRole('button', { name: /delete my account/i }));

    const confirmButton = screen.getByRole('button', { name: /yes, delete account/i });
    const confirmInput = screen.getByLabelText(/type.*delete.*to confirm/i);

    expect(confirmButton).toBeDisabled();

    fireEvent.change(confirmInput, { target: { value: 'delete' } });
    expect(confirmButton).toBeDisabled();

    fireEvent.change(confirmInput, { target: { value: 'DELETE ME' } });
    expect(confirmButton).toBeDisabled();

    fireEvent.change(confirmInput, { target: { value: 'DELETE' } });
    expect(confirmButton).not.toBeDisabled();
  });

  it('DeleteSection does not call deleteUser when confirmation text is wrong', () => {
    render();
    fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));
    fireEvent.click(screen.getByRole('button', { name: /delete my account/i }));

    const confirmInput = screen.getByLabelText(/type.*delete.*to confirm/i);
    fireEvent.change(confirmInput, { target: { value: 'delete' } });
    fireEvent.click(screen.getByRole('button', { name: /yes, delete account/i }));

    expect(mockDeleteUser).not.toHaveBeenCalled();
  });

  it('DeleteSection revokes the auth identity after deleting the person and before signing out', async () => {
    mockDeleteUser.mockResolvedValueOnce({ data: { id: 'p-1' }, error: null });
    render();
    fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));
    fireEvent.click(screen.getByRole('button', { name: /delete my account/i }));

    const confirmInput = screen.getByLabelText(/type.*delete.*to confirm/i);
    fireEvent.change(confirmInput, { target: { value: 'DELETE' } });
    fireEvent.click(screen.getByRole('button', { name: /yes, delete account/i }));

    await waitFor(() => expect(mockDeleteUser).toHaveBeenCalledWith('p-1'));
    await waitFor(() => expect(mockRevokeSelfAuthIdentity).toHaveBeenCalledOnce());
    await waitFor(() => expect(mockSignOut).toHaveBeenCalled());
    // MYK9-3817: nothing later promises ring alerts to a deleted account.
    expect(localStorage.getItem('myk9-ring-alerts-off')).toBe('told');

    expect(mockDeleteUser.mock.invocationCallOrder[0]).toBeLessThan(
      mockRevokeSelfAuthIdentity.mock.invocationCallOrder[0]
    );
    expect(mockRevokeSelfAuthIdentity.mock.invocationCallOrder[0]).toBeLessThan(
      mockSignOut.mock.invocationCallOrder[0]
    );
  });

  it('DeleteSection surfaces the owns-live-dogs server rejection reason', async () => {
    // getUserFriendlyError only maps error codes (MK001 → friendly text) in its
    // production branch; vitest runs with DEV=true, so stub it off for this test.
    vi.stubEnv('DEV', false);
    mockDeleteUser.mockResolvedValueOnce({
      data: null,
      error: { code: 'MK001', message: 'people_owns_dogs_guard' },
    });
    render();
    fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));
    fireEvent.click(screen.getByRole('button', { name: /delete my account/i }));

    const confirmInput = screen.getByLabelText(/type.*delete.*to confirm/i);
    fireEvent.change(confirmInput, { target: { value: 'DELETE' } });
    fireEvent.click(screen.getByRole('button', { name: /yes, delete account/i }));

    await waitFor(() =>
      expect(screen.getByText(/still owns dogs.*delete those dogs first/i)).toBeInTheDocument()
    );
    expect(mockSignOut).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });

  it('DeleteSection retries only identity revocation after a transport failure', async () => {
    mockDeleteUser.mockResolvedValueOnce({ data: { id: 'p-1' }, error: null });
    mockRevokeSelfAuthIdentity
      .mockResolvedValueOnce({ revoked: false, error: new Error('network unavailable') })
      .mockResolvedValueOnce({ revoked: true, error: null });
    render();
    fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));
    fireEvent.click(screen.getByRole('button', { name: /delete my account/i }));
    fireEvent.change(screen.getByLabelText(/type.*delete.*to confirm/i), {
      target: { value: 'DELETE' },
    });
    fireEvent.click(screen.getByRole('button', { name: /yes, delete account/i }));

    await waitFor(() =>
      expect(
        screen.getByText(/profile was deleted, but we couldn't disable sign-in.*try again/i)
      ).toBeInTheDocument()
    );
    expect(mockDeleteUser).toHaveBeenCalledOnce();
    expect(mockSignOut).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /try disabling sign-in again/i }));

    await waitFor(() => expect(mockRevokeSelfAuthIdentity).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(mockSignOut).toHaveBeenCalledOnce());
    expect(mockDeleteUser).toHaveBeenCalledOnce();
  });

  it('DeleteSection retries a pending revocation after the page reloads without re-deleting', async () => {
    localStorage.setItem('myk9:pending-self-delete-auth-revocation:u-1', 'true');
    render();
    fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));
    fireEvent.click(screen.getByRole('button', { name: /delete my account/i }));
    fireEvent.change(screen.getByLabelText(/type.*delete.*to confirm/i), {
      target: { value: 'DELETE' },
    });
    fireEvent.click(screen.getByRole('button', { name: /try disabling sign-in again/i }));

    await waitFor(() => expect(mockRevokeSelfAuthIdentity).toHaveBeenCalledOnce());
    await waitFor(() => expect(mockSignOut).toHaveBeenCalledOnce());
    expect(mockDeleteUser).not.toHaveBeenCalled();
    expect(localStorage.getItem('myk9:pending-self-delete-auth-revocation:u-1')).toBeNull();
  });

  it('DeleteSection does not retry a pending revocation created by another account', async () => {
    localStorage.setItem('myk9:pending-self-delete-auth-revocation:u-1', 'true');
    mockAuthUserId = 'u-2';
    mockDeleteUser.mockResolvedValueOnce({ data: { id: 'p-1' }, error: null });
    render();
    fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));
    fireEvent.click(screen.getByRole('button', { name: /delete my account/i }));
    fireEvent.change(screen.getByLabelText(/type.*delete.*to confirm/i), {
      target: { value: 'DELETE' },
    });
    fireEvent.click(screen.getByRole('button', { name: /yes, delete account/i }));

    await waitFor(() => expect(mockDeleteUser).toHaveBeenCalledWith('p-1'));
    expect(localStorage.getItem('myk9:pending-self-delete-auth-revocation:u-1')).toBe('true');
  });

  it('DeleteSection confirms success with a toast before signing out', async () => {
    mockDeleteUser.mockResolvedValueOnce({ data: { id: 'p-1' }, error: null });
    render();
    fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));
    fireEvent.click(screen.getByRole('button', { name: /delete my account/i }));
    fireEvent.change(screen.getByLabelText(/type.*delete.*to confirm/i), {
      target: { value: 'DELETE' },
    });
    fireEvent.click(screen.getByRole('button', { name: /yes, delete account/i }));

    await waitFor(() => expect(mockToastSuccess).toHaveBeenCalled());
    await waitFor(() => expect(mockSignOut).toHaveBeenCalled());
  });

  it('DeleteSection reports an accurate message when only sign-out fails', async () => {
    mockDeleteUser.mockResolvedValueOnce({ data: { id: 'p-1' }, error: null });
    mockSignOut.mockRejectedValueOnce(new Error('network down'));
    render();
    fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));
    fireEvent.click(screen.getByRole('button', { name: /delete my account/i }));
    fireEvent.change(screen.getByLabelText(/type.*delete.*to confirm/i), {
      target: { value: 'DELETE' },
    });
    fireEvent.click(screen.getByRole('button', { name: /yes, delete account/i }));

    await waitFor(() =>
      expect(screen.getByText(/account was deleted, but signing out failed/i)).toBeInTheDocument()
    );
    expect(mockToastSuccess).toHaveBeenCalled();
  });

  it('shows save/discard buttons when form is dirty', () => {
    mockForm.isDirty = true;
    render();
    expect(screen.getByRole('button', { name: /save changes/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /discard/i })).toBeInTheDocument();
  });

  it('shows success flash after reset', async () => {
    render();
    fireEvent.click(screen.getByRole('button', { name: /reset all settings/i }));
    await waitFor(() => {
      expect(screen.getByText(/reset to defaults/i)).toBeInTheDocument();
    });
  });

  // MYK9-1843: an unknown error never reaches the screen as its own text.
  it('shows a fixed sentence, not the thrown text, when a reset fails', async () => {
    mockResetToDefaults.mockRejectedValueOnce(
      new Error('relation "user_preferences" does not exist')
    );
    render();
    fireEvent.click(screen.getByRole('button', { name: /reset all settings/i }));
    const flash = await screen.findByTestId('account-flash-overlay');
    expect(flash).toHaveTextContent("We couldn't reset your settings. Try again.");
    expect(flash).not.toHaveTextContent('user_preferences');
  });

  it('logs a PostgREST-shaped reset failure as an Error carrying its message and code', async () => {
    const logSpy = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    mockResetToDefaults.mockRejectedValueOnce({
      message: 'permission denied for table prefs',
      code: '42501',
    });
    render();
    fireEvent.click(screen.getByRole('button', { name: /reset all settings/i }));
    await screen.findByTestId('account-flash-overlay');
    expect(logSpy).toHaveBeenCalledWith(
      expect.any(String),
      'account',
      { code: '42501' },
      expect.objectContaining({ message: 'permission denied for table prefs' })
    );
    expect(logSpy.mock.calls[0]?.[3]).toBeInstanceOf(Error);
    logSpy.mockRestore();
  });

  it('says a setting needs a connection when the hook refuses it for being offline', async () => {
    mockResetToDefaults.mockRejectedValueOnce(new Error(NEEDS_CONNECTION_MESSAGE));
    render();
    fireEvent.click(screen.getByRole('button', { name: /reset all settings/i }));
    expect(await screen.findByTestId('account-flash-overlay')).toHaveTextContent(
      'That needs a connection. Connect to the internet and try again.'
    );
  });

  it('renders the flash as a fixed overlay so it never reflows the nav', async () => {
    render();
    const nav = screen.getByRole('navigation', { name: /account sections/i });
    const navTopBefore = nav.getBoundingClientRect().top;

    fireEvent.click(screen.getByRole('button', { name: /reset all settings/i }));
    await waitFor(() => {
      expect(screen.getByTestId('account-flash-overlay')).toBeInTheDocument();
    });

    // Overlay is taken out of document flow (fixed position), so it never
    // pushes the nav down — geometry assertion per account-page-ux-remediation
    // Decision 5.
    expect(screen.getByTestId('account-flash-overlay')).toHaveClass('fixed');
    expect(nav.getBoundingClientRect().top).toBe(navTopBefore);
  });
});
