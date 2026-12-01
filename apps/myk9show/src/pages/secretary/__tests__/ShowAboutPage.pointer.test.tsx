import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import type { Show } from '@/types/show-types';
import ShowAboutPage from '../ShowAboutPage';

const harness = vi.hoisted(() => ({ canManageShow: true }));

vi.mock('@/components/shows/ShowDetails/showManagementOutlet', () => ({
  useShowManagementOutlet: () => ({
    show: { id: 'show-1', name: 'Heartland', clubId: 'club-1', status: 'draft' } as unknown as Show,
    canManageShow: harness.canManageShow,
    judges: [],
    managerEntryCount: 0,
    trials: [],
    classes: [],
  }),
}));
vi.mock('@/features/premium/PremiumDownloadCard', () => ({ PremiumDownloadCard: () => null }));
vi.mock('@/features/premium/LandingPageCard', () => ({ LandingPageCard: () => null }));
vi.mock('@/features/show-workbench/useShowWithLiveUses', () => ({
  useShowWithLiveUses: (show: unknown) => show,
}));
vi.mock('@/components/shows/about/ShowAboutFacts', () => ({
  ShowAboutEntries: () => null,
  ShowAboutWhere: () => null,
  ShowAboutWithdrawal: () => null,
}));
vi.mock('@/components/shows/overview/AboutThisShowCard', () => ({
  AboutThisShowCard: () => null,
}));
vi.mock('@/components/shows/about/ShowAboutAccessCodesLink', () => ({
  ShowAboutAccessCodesLink: () => null,
}));

describe('ShowAboutPage requirement lists (MYK9-2643)', () => {
  it('shows no requirement or blocker boxes, only a link to the Show Desk checklist', () => {
    Element.prototype.scrollIntoView = vi.fn();
    render(<ShowAboutPage />);
    expect(screen.queryByText('Before you can publish')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Premium list requirements' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Show Desk checklist' })).toHaveAttribute(
      'href',
      '/shows/show-1#before-you-can-publish'
    );
  });
});
