import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { createTestQueryClient, render } from '@/test/utils/testUtils';
import RecordsSection from './RecordsSection';

// PremiumReadOnlyNotice reads the switch itself: it offers an upgrade only
// while the switch is known to be off (MYK9-2598).
const switchState = vi.hoisted(() => ({ included: false as boolean | null }));
vi.mock('@/features/entitlement/usePremiumIncluded', () => ({
  usePremiumIncluded: () => ({ included: switchState.included, readAt: null }),
}));

// The real useEntitlement runs; only the query layer underneath it is mocked.
const accountRead = vi.hoisted(() => ({ mode: 'ok' as 'ok' | 'pending' | 'fail' }));
vi.mock('@/services/database/entitlement/context', () => ({
  fetchOwnEntitlementContext: () => {
    if (accountRead.mode === 'pending') return new Promise(() => {});
    if (accountRead.mode === 'fail') return Promise.reject(new Error('offline'));
    return Promise.resolve({
      evaluated_at: new Date().toISOString(),
      paid_tier: 'free',
      paid_expires_at: null,
      grant_type: null,
      grant_status: null,
      grant_starts_at: null,
      grant_ends_at: null,
      scored_show_count: 0,
    });
  },
}));
vi.mock('@/services/database/entitlement/premiumIncluded', () => ({
  fetchPremiumIncluded: () => Promise.resolve(switchState.included ?? false),
}));
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ user: { id: 'user-1' } }),
}));

vi.mock('@/components/dogs/DogDetails/HealthRecords/HealthRecordsSection', () => ({
  // `user.isPremium` is surfaced too: it is the `enabled` flag for the
  // Premium-only statistics/alerts reads, a separate axis from `readOnly`.
  default: ({
    readOnly,
    canDelete = true,
    user,
  }: {
    readOnly?: boolean;
    canDelete?: boolean;
    user: { isPremium: boolean };
  }) => (
    <div data-testid="health-records-section">
      Health records {readOnly ? 'read-only' : 'editable'}{' '}
      {user.isPremium ? 'premium-reads' : 'free-reads'} {canDelete ? 'delete-ok' : 'delete-blocked'}
    </div>
  ),
}));
vi.mock('@/components/dogs/DogDetails/TrainingJournal/TrainingSection', () => ({
  default: ({ readOnly }: { readOnly?: boolean }) => (
    <div data-testid="training-section">Training {readOnly ? 'read-only' : 'editable'}</div>
  ),
}));
vi.mock('@/components/dogs/DogDetails/Pedigree/PedigreeSection', () => ({
  default: ({ readOnly }: { readOnly?: boolean }) => (
    <div data-testid="pedigree-section">Pedigree {readOnly ? 'read-only' : 'editable'}</div>
  ),
}));

describe('RecordsSection downgrade state', () => {
  beforeEach(() => {
    switchState.included = false;
    accountRead.mode = 'ok';
  });

  it('holds back the upgrade notice while the account lookup is pending behind a remembered off', async () => {
    accountRead.mode = 'pending';
    render(
      <RecordsSection
        dogId="dog-1"
        view="health"
        isPremium={false}
        canWrite={false}
        onViewChange={vi.fn()}
      />
    );

    expect(await screen.findByTestId('health-records-section')).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: /records are read-only/i })
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Upgrade to Premium')).not.toBeInTheDocument();
  });

  it('shows no upgrade notice when the account lookup failed offline with nothing cached', async () => {
    accountRead.mode = 'fail';
    const queryClient = createTestQueryClient();
    render(
      <RecordsSection
        dogId="dog-1"
        view="health"
        isPremium={false}
        canWrite={false}
        onViewChange={vi.fn()}
      />,
      { queryClient }
    );

    expect(await screen.findByTestId('health-records-section')).toBeInTheDocument();
    // The account read has settled in its error state: the notice is withheld
    // because the answer failed, not because it had not arrived yet.
    await waitFor(() =>
      expect(
        queryClient
          .getQueryCache()
          .findAll()
          .some(query => query.state.status === 'error')
      ).toBe(true)
    );
    expect(screen.queryByText('Upgrade to Premium')).not.toBeInTheDocument();
  });

  it('keeps Health readable for free users and marks it read-only', async () => {
    render(
      <RecordsSection
        dogId="dog-1"
        view="health"
        isPremium={false}
        canWrite={false}
        onViewChange={vi.fn()}
      />
    );

    expect(await screen.findByTestId('health-records-section')).toHaveTextContent('read-only');
    expect(screen.queryByText('Premium Feature')).not.toBeInTheDocument();
    expect(
      await screen.findByRole('heading', { name: /records are read-only/i })
    ).toBeInTheDocument();
  });

  it('lets a downgraded owner keep deleting their own health records', async () => {
    render(
      <RecordsSection
        dogId="dog-1"
        view="health"
        isPremium={false}
        canWrite={false}
        onViewChange={vi.fn()}
      />
    );

    expect(await screen.findByTestId('health-records-section')).toHaveTextContent('delete-ok');
  });

  it('blocks delete on the read-only vaccinations-only surface for non-owners', async () => {
    render(
      <RecordsSection
        dogId="dog-1"
        view="health"
        isPremium={false}
        canWrite={false}
        vaccinationsOnly
        readOnly
        onViewChange={vi.fn()}
      />
    );

    expect(await screen.findByTestId('health-records-section')).toHaveTextContent('delete-blocked');
  });

  it('keeps Training and Pedigree readable for free users and marks them read-only', async () => {
    const { rerender } = render(
      <RecordsSection
        dogId="dog-1"
        view="training"
        isPremium={false}
        canWrite={false}
        onViewChange={vi.fn()}
      />
    );

    expect(await screen.findByTestId('training-section')).toHaveTextContent('read-only');

    rerender(
      <RecordsSection
        dogId="dog-1"
        view="pedigree"
        isPremium={false}
        canWrite={false}
        onViewChange={vi.fn()}
      />
    );
    expect(await screen.findByTestId('pedigree-section')).toHaveTextContent('read-only');
  });

  it('leaves Premium records editable for subscribers', async () => {
    render(
      <RecordsSection dogId="dog-1" view="training" isPremium canWrite onViewChange={vi.fn()} />
    );

    expect(await screen.findByTestId('training-section')).toHaveTextContent('editable');
    expect(
      screen.queryByRole('heading', { name: /records are read-only/i })
    ).not.toBeInTheDocument();
  });

  it('an untrusted entitlement locks writes without dropping the Premium display tier', async () => {
    // `isPremium` also enables the Premium-only health statistics/alerts READS
    // (useDogHealthDataQuery's `enabled`), so it must stay true here — only the
    // write surface closes.
    render(
      <RecordsSection
        dogId="dog-1"
        view="health"
        isPremium
        canWrite={false}
        onViewChange={vi.fn()}
      />
    );

    expect(await screen.findByTestId('health-records-section')).toHaveTextContent('read-only');
    expect(screen.getByTestId('health-records-section')).toHaveTextContent('premium-reads');
  });

  it('while the switch is unknown: read-only, but no upgrade notice', async () => {
    switchState.included = null;
    render(
      <RecordsSection
        dogId="dog-1"
        view="training"
        isPremium={false}
        canWrite={false}
        onViewChange={vi.fn()}
      />
    );

    expect(await screen.findByTestId('training-section')).toHaveTextContent('read-only');
    expect(
      screen.queryByRole('heading', { name: /records are read-only/i })
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Upgrade to Premium')).not.toBeInTheDocument();
  });
});
