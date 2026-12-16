import { fireEvent, render, screen, waitFor } from '@/test/utils/testUtils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ClubPremiumTemplate } from '@/types/premium-types';
import {
  SUGGESTED_AKC_AWARDS,
  SUGGESTED_AKC_NOTICES,
} from '@/features/premium/premiumSuggestedWording';
import { PremiumTemplatesTab } from '../PremiumTemplatesTab';

const updateMock = vi.hoisted(() => vi.fn());
const templatesRef = vi.hoisted(() => ({ current: [] as unknown[] }));

vi.mock('@/hooks/queries/usePremiumTemplates', () => ({
  useClubPremiumTemplates: () => ({ data: templatesRef.current, isLoading: false }),
  useCreatePremiumTemplate: () => ({ mutateAsync: vi.fn(), isPending: false, isError: false }),
  useUpdatePremiumTemplate: () => ({ mutateAsync: updateMock, isPending: false, isError: false }),
  useDeletePremiumTemplate: () => ({ mutate: vi.fn(), isPending: false }),
}));

vi.mock('@/hooks/queries/usePremiumGenerations', () => ({
  useRecentPremiumGenerations: () => ({ data: [] }),
}));

const template: ClubPremiumTemplate = {
  id: 'tpl-1',
  clubId: 'club-1',
  name: 'Scent Work',
  trialType: null,
  isDefault: true,
  style: 'monogram',
  vetClinicName: null,
  vetClinicAddress: null,
  vetClinicPhone: null,
  accommodations: [],
  coverImageUrl: null,
  hospitalityNotes: null,
  awardsDescription: 'Our own ribbons only.',
  additionalNotes: null,
  limitedMobilityNotes: null,
  rvHookupNotes: null,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

describe('PremiumTemplatesTab suggested wording (MYK9-3127)', () => {
  afterEach(() => {
    updateMock.mockReset();
    templatesRef.current = [];
  });

  it('fills empty notices, keeps written awards until confirmed, and saves both', async () => {
    templatesRef.current = [template];
    updateMock.mockResolvedValue(undefined);
    render(<PremiumTemplatesTab clubId="club-1" onClose={undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));

    fireEvent.click(
      screen.getByRole('button', { name: 'Use suggested AKC safety and conduct wording' })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Use suggested AKC awards wording' }));
    // Awards already hold the club's own text: one click only asks.
    expect(screen.getByDisplayValue('Our own ribbons only.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Click again to replace what is written' }));

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(updateMock).toHaveBeenCalledWith({
        id: 'tpl-1',
        updates: expect.objectContaining({
          awardsDescription: SUGGESTED_AKC_AWARDS,
          additionalNotes: SUGGESTED_AKC_NOTICES,
        }),
      })
    );
  });
});
