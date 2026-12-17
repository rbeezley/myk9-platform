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
    // Once filled, the button goes away too.
    expect(
      screen.queryByRole('button', { name: 'Use suggested AKC safety and conduct wording' })
    ).toBeNull();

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

  it('adds the limit lines after the existing notes, asks for the Detective number, and holds Save until it is typed (MYK9-3129)', async () => {
    templatesRef.current = [{ ...template, additionalNotes: 'Crating is available.' }];
    updateMock.mockResolvedValue(undefined);
    render(<PremiumTemplatesTab clubId="club-1" onClose={undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Add suggested judging hours and Detective limit wording',
      })
    );
    expect(
      screen.queryByRole('button', {
        name: 'Add suggested judging hours and Detective limit wording',
      })
    ).toBeNull();
    expect(screen.getByRole('alert').textContent).toContain('number of Detective teams');
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);

    const notes = screen.getByDisplayValue(/Crating is available\./) as HTMLTextAreaElement;
    expect(notes.value.startsWith('Crating is available.\n\nJudging is limited to 8 hours')).toBe(
      true
    );
    fireEvent.change(notes, { target: { value: notes.value.replace('[number]', '30') } });
    expect(screen.queryByRole('alert')).toBeNull();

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

  it('holds Save while the Detective number is missing, even when the placeholder was deleted (MYK9-3129)', () => {
    templatesRef.current = [template];
    render(<PremiumTemplatesTab clubId="club-1" onClose={undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Add suggested judging hours and Detective limit wording',
      })
    );
    const notes = screen.getByDisplayValue(/Judging is limited/) as HTMLTextAreaElement;
    fireEvent.change(notes, { target: { value: notes.value.replace('[number] ', '') } });
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(notes, {
      target: { value: notes.value.replace('class is limited to ', 'class is limited to 12 ') },
    });
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(
      false
    );
  });

  it('offers both suggestions in either order and never overwrites or repeats the notes (MYK9-3129)', () => {
    templatesRef.current = [{ ...template, additionalNotes: null }];
    render(<PremiumTemplatesTab clubId="club-1" onClose={undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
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
    expect(notes.value).toContain(SUGGESTED_AKC_NOTICES);
    expect(notes.value.split(SUGGESTED_AKC_NOTICES)).toHaveLength(2);
    expect(
      screen.queryByRole('button', { name: 'Use suggested AKC safety and conduct wording' })
    ).toBeNull();
  });
});
