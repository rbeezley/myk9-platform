import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import RecordsSection from './RecordsSection';

// PremiumReadOnlyNotice reads the switch itself: it offers an upgrade only
// while the switch is known to be off (MYK9-2598).
const switchState = vi.hoisted(() => ({ included: false as boolean | null }));
vi.mock('@/features/entitlement/usePremiumIncluded', () => ({
  usePremiumIncluded: () => ({ included: switchState.included, readAt: null }),
}));

const entitlementState = vi.hoisted(() => ({ isLoading: false }));
vi.mock('@/features/entitlement/useEntitlement', () => ({
  useEntitlement: () => ({ isLoading: entitlementState.isLoading }),
}));

vi.mock('@/components/dogs/DogDetails/HealthRecords/HealthRecordsSection', () => ({
  // `user.isPremium` is surfaced too: it is the `enabled` flag for the
  // Premium-only statistics/alerts reads, a separate axis from `readOnly`.
  default: ({ readOnly, user }: { readOnly?: boolean; user: { isPremium: boolean } }) => (
    <div data-testid="health-records-section">
      Health records {readOnly ? 'read-only' : 'editable'}{' '}
      {user.isPremium ? 'premium-reads' : 'free-reads'}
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
    entitlementState.isLoading = false;
  });

  it('holds back the upgrade notice while the account lookup is pending behind a remembered off', async () => {
    entitlementState.isLoading = true;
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
    expect(screen.getByRole('heading', { name: /records are read-only/i })).toBeInTheDocument();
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
