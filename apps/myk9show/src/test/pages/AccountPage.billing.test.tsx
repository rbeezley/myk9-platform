import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import AccountPage from '@/pages/AccountPage';
import { UserRole } from '@/types/auth-types';

// MYK9-2598: Plan & billing shows only while the premium_included switch is
// known to be off, or for an account with a confirmed paid subscription.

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
} = {
  premiumIncluded: false,
  hasPaidSubscription: false,
};
vi.mock('@/hooks/useSubscriptionGate', () => ({
  useSubscriptionGate: () => ({
    isEarlyAdopter: false,
    foundingUntil: null,
    premiumIncluded: gate.premiumIncluded,
    hasPaidSubscription: gate.hasPaidSubscription,
    isLoading: false,
  }),
}));

beforeEach(() => {
  gate.premiumIncluded = false;
  gate.hasPaidSubscription = false;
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

  it('offers no Plan & billing while the switch is unknown; a deep link falls back to Profile', () => {
    gate.premiumIncluded = null;
    render(<AccountPage />, { initialRoute: '/account?section=billing' });

    expect(screen.queryByRole('button', { name: 'Plan & billing' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('subscription-manager')).not.toBeInTheDocument();
    expect(screen.getByText('Personal information')).toBeInTheDocument();
  });

  it('shows Plan & billing for a paid account while the switch is unknown', () => {
    gate.premiumIncluded = null;
    gate.hasPaidSubscription = true;
    render(<AccountPage />, { initialRoute: '/account?section=billing' });

    expect(screen.getByRole('button', { name: 'Plan & billing' })).toBeInTheDocument();
    expect(screen.getByTestId('subscription-manager')).toBeInTheDocument();
  });

  it('shows Plan & billing while the switch is off', () => {
    render(<AccountPage />, { initialRoute: '/account?section=billing' });

    expect(screen.getByRole('button', { name: 'Plan & billing' })).toBeInTheDocument();
    expect(screen.getByTestId('subscription-manager')).toBeInTheDocument();
  });
});
