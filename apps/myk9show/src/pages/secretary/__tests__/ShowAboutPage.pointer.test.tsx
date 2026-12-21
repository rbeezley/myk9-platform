import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import type { Show } from '@/types/show-types';
import ShowAboutPage from '../ShowAboutPage';

const harness = vi.hoisted(() => ({ canManageShow: true, status: 'draft' }));

vi.mock('@/components/shows/ShowDetails/showManagementOutlet', () => ({
  useShowManagementOutlet: () => ({
    show: {
      id: 'show-1',
      name: 'Heartland',
      clubId: 'club-1',
      status: harness.status,
    } as unknown as Show,
    canManageShow: harness.canManageShow,
    judges: [],
    managerEntryCount: 0,
    trials: [],
    classes: [],
  }),
}));
vi.mock('@/features/premium/PremiumDownloadCard', () => ({ PremiumDownloadCard: () => null }));
vi.mock('@/features/show-workbench/useShowWithLiveUses', () => ({
  useShowWithLiveUses: (show: unknown) => show,
}));
vi.mock('@/components/shows/about/ShowAboutFacts', () => ({
  ShowAboutEntries: () => null,
  ShowAboutWhere: () => null,
}));
vi.mock('@/components/shows/about/ShowAboutWithdrawal', () => ({
  ShowAboutWithdrawal: () => null,
  WITHDRAWAL_POLICY_ANCHOR: 'details-withdrawal-policy',
}));
vi.mock('@/components/shows/about/ShowAboutPeople', () => ({ ShowAboutPeople: () => null }));
vi.mock('@/components/shows/about/ShowAboutTools', () => ({ ShowAboutTools: () => null }));

describe('ShowAboutPage requirement lists (MYK9-2643)', () => {
  it('shows no requirement or blocker boxes, only a link to Needs Attention', () => {
    render(<ShowAboutPage />);
    expect(screen.queryByText('Before you can publish')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Premium list requirements' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Needs Attention' })).toHaveAttribute(
      'href',
      '/shows/show-1/attention#publish-requirements'
    );
    expect(screen.queryByRole('link', { name: 'Show Desk' })).toBeNull();
  });

  it('drops the pointer once the show is past draft', () => {
    harness.status = 'published';
    render(<ShowAboutPage />);
    expect(screen.queryByRole('link', { name: 'Needs Attention' })).toBeNull();
    harness.status = 'draft';
  });
});
