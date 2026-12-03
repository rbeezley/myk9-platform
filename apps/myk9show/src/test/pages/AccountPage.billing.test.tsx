import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import AccountPage from '@/pages/AccountPage';
import { UserRole } from '@/types/auth-types';

// MYK9-2598: the Plan & billing section is hidden while the premium_included
// switch is on, unless the account has a paid subscription.

vi.mock('@/hooks/useProfileForm', () => ({
  useProfileForm: () => ({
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
      dateOfBirth: '',
      juniorHandlerNumbers: {},
    },
    errors: {},
    setValue: vi.fn(),
    save: vi.fn(),
    reset: vi.fn(),
    isDirty: false,
    saving: false,
  }),
}));
vi.mock('@/hooks/useAvatarUpload', () => ({
  useAvatarUpload: () => ({ upload: vi.fn(), uploading: false }),
}));
vi.mock('@/hooks/useUsers', () => ({ useUpdatePerson: () => ({ mutate: vi.fn() }) }));
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    signOut: vi.fn(),
    user: { id: 'u-1' },
    getUserRoles: () => [UserRole.EXHIBITOR],
    rbacUserRoles: [],
  }),
}));
vi.mock('@/hooks/queries/useClubsDatabase', () => ({ useClubsQuery: () => ({ data: [] }) }));
vi.mock('@/hooks/useAuthUser', () => ({
  useAuthUser: () => ({ id: 'u-1', email: 'jane@example.com' }),
}));
vi.mock('@/hooks/useUserPreferences', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/useUserPreferences')>()),
  useUserPreferences: () => ({
    preferences: null,
    loading: false,
    updatePreferences: vi.fn(),
    resetToDefaults: vi.fn(),
  }),
}));
vi.mock('@/lib/networkUtils', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/networkUtils')>()),
  useOnlineStatus: () => true,
}));
vi.mock('@/hooks/useTheme', () => ({
  useTheme: () => ({ mode: 'light', setThemeMode: vi.fn() }),
}));
vi.mock('@/components/subscription/SubscriptionManager', () => ({
  SubscriptionManager: () => <div data-testid="subscription-manager" />,
}));
vi.mock('@/hooks/useExhibitorProfile', () => ({ useExhibitorProfile: () => ({ profile: null }) }));

const gate: {
  premiumIncluded: boolean | null;
  hasPaidSubscription: boolean;
  isPaidStatusPending: boolean;
} = {
  premiumIncluded: false,
  hasPaidSubscription: false,
  isPaidStatusPending: false,
};
vi.mock('@/hooks/useSubscriptionGate', () => ({
  useSubscriptionGate: () => ({
    isEarlyAdopter: false,
    foundingUntil: null,
    premiumIncluded: gate.premiumIncluded,
    hasPaidSubscription: gate.hasPaidSubscription,
    isPaidStatusPending: gate.isPaidStatusPending,
    isLoading: false,
  }),
}));

beforeEach(() => {
  gate.premiumIncluded = false;
  gate.hasPaidSubscription = false;
  gate.isPaidStatusPending = false;
});

describe('AccountPage Plan & billing and the premium_included switch', () => {
  it('hides Plan & billing while on for an account with no paid subscription', () => {
    gate.premiumIncluded = true;
    render(<AccountPage />, { initialRoute: '/account?section=billing' });

    expect(screen.queryByRole('button', { name: 'Plan & billing' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('subscription-manager')).not.toBeInTheDocument();
    expect(screen.getByText('Personal information')).toBeInTheDocument();
  });

  it('shows Plan & billing while on for a paid account', () => {
    gate.premiumIncluded = true;
    gate.hasPaidSubscription = true;
    render(<AccountPage />, { initialRoute: '/account?section=billing' });

    expect(screen.getByRole('button', { name: 'Plan & billing' })).toBeInTheDocument();
    expect(screen.getByTestId('subscription-manager')).toBeInTheDocument();
  });

  it('offers no Plan & billing while the switch is unknown, and waits on a deep link', () => {
    gate.premiumIncluded = null;
    render(<AccountPage />, { initialRoute: '/account?section=billing' });

    expect(screen.queryByRole('button', { name: 'Plan & billing' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('subscription-manager')).not.toBeInTheDocument();
    expect(screen.getByRole('status', { name: /loading plan and billing/i })).toBeInTheDocument();
    expect(screen.queryByText('Personal information')).not.toBeInTheDocument();
  });

  it('waits on a billing deep link while on and the paid result is still pending', () => {
    gate.premiumIncluded = true;
    gate.isPaidStatusPending = true;
    render(<AccountPage />, { initialRoute: '/account?section=billing' });

    expect(screen.getByRole('status', { name: /loading plan and billing/i })).toBeInTheDocument();
    expect(screen.queryByText('Personal information')).not.toBeInTheDocument();
    expect(screen.queryByTestId('subscription-manager')).not.toBeInTheDocument();
  });

  it('shows Plan & billing while the switch is off', () => {
    render(<AccountPage />, { initialRoute: '/account?section=billing' });

    expect(screen.getByRole('button', { name: 'Plan & billing' })).toBeInTheDocument();
    expect(screen.getByTestId('subscription-manager')).toBeInTheDocument();
  });
});
