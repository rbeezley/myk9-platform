import { fireEvent, render, screen, waitFor } from '@/test/utils/testUtils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ClubPremiumTemplate } from '@/types/premium-types';
import { SUGGESTED_AKC_NOTICES } from '@/features/premium/premiumSuggestedWording';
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

  it('fills the empty notices, hides the awards button over written text, and saves both', async () => {
    templatesRef.current = [template];
    updateMock.mockResolvedValue(undefined);
    render(<PremiumTemplatesTab clubId="club-1" onClose={undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));

    // Awards hold the club's own text: no way to overwrite it.
    expect(screen.queryByRole('button', { name: 'Use suggested AKC awards wording' })).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: 'Use suggested AKC safety and conduct wording' })
    );

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(updateMock).toHaveBeenCalledWith({
        id: 'tpl-1',
        updates: expect.objectContaining({
          awardsDescription: 'Our own ribbons only.',
          additionalNotes: SUGGESTED_AKC_NOTICES,
        }),
      })
    );
  });

  it('keeps the limits button off until a Detective number is typed, then adds the wording after the notes (MYK9-3129)', async () => {
    templatesRef.current = [{ ...template, additionalNotes: 'Crating is available.' }];
    updateMock.mockResolvedValue(undefined);
    render(<PremiumTemplatesTab clubId="club-1" onClose={undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));

    const add = () =>
      screen.getByRole('button', {
        name: 'Add suggested judging hours and Detective limit wording',
      }) as HTMLButtonElement;
    expect(add().disabled).toBe(true);
    const teams = screen.getByLabelText('Detective teams per day');
    for (const bad of ['0', 'abc']) {
      fireEvent.change(teams, { target: { value: bad } });
      expect(add().disabled).toBe(true);
    }
    fireEvent.change(teams, { target: { value: '30' } });
    expect(add().disabled).toBe(false);
    fireEvent.click(add());

    const notes = screen.getByDisplayValue(/Crating is available\./) as HTMLTextAreaElement;
    expect(notes.value).toBe(
      'Crating is available.\n\nJudging is limited to 8 hours per judge per day. The Detective class is limited to 30 teams per day.'
    );
    // The number is cleared, so the button waits for a fresh one.
    expect(add().disabled).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(updateMock).toHaveBeenCalledWith({
        id: 'tpl-1',
        updates: expect.objectContaining({
          additionalNotes: expect.stringContaining('limited to 30 teams per day.'),
        }),
      })
    );
  });

  it('offers both suggestions in either order and never overwrites or repeats the notes (MYK9-3129)', () => {
    templatesRef.current = [{ ...template, additionalNotes: null }];
    render(<PremiumTemplatesTab clubId="club-1" onClose={undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Detective teams per day'), { target: { value: '1' } });
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Add suggested judging hours and Detective limit wording',
      })
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Use suggested AKC safety and conduct wording' })
    );
    const notes = screen.getByDisplayValue(/Judging is limited/) as HTMLTextAreaElement;
    expect(notes.value.startsWith('Judging is limited to 8 hours')).toBe(true);
    expect(notes.value).toContain('limited to 1 team per day');
    expect(notes.value.split(SUGGESTED_AKC_NOTICES)).toHaveLength(2);
  });

  it('starts every template with an empty Detective number (MYK9-3129)', () => {
    templatesRef.current = [
      template,
      { ...template, id: 'tpl-2', name: 'Other', isDefault: false },
    ];
    render(<PremiumTemplatesTab clubId="club-1" onClose={undefined} />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0]);
    fireEvent.change(screen.getByLabelText('Detective teams per day'), { target: { value: '30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[1]);
    expect((screen.getByLabelText('Detective teams per day') as HTMLInputElement).value).toBe('');
  });
});
