import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@/test/utils/testUtils';
import { ShowStyleControl } from '../ShowStyleControl';
import { setSavedStyle } from '../savedStyle';

const save = vi.hoisted(() => vi.fn());
const show = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));

vi.mock('@/features/premium/showStylePersistence', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/premium/showStylePersistence')>()),
  saveShowDraftStyle: save,
}));
vi.mock('@/hooks/useFastShowDetails', () => ({
  useFastShowDetails: (id: string) => ({
    show: id === 'show-2' ? { id, name: 'Other Show', style: 'poster' } : show.current,
    isLoading: false,
  }),
}));
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ user: { id: 'user-1' } }),
}));
vi.mock('../StylePreview', () => ({ StylePreview: () => null }));

describe('ShowStyleControl (MYK9-3405)', () => {
  beforeEach(() => {
    save.mockReset().mockResolvedValue(undefined);
    setSavedStyle('show-1', undefined);
    show.current = { id: 'show-1', name: 'Test Show', style: 'fieldGuide' };
  });

  it('names the style as the picker does, not by its stored value', () => {
    render(<ShowStyleControl showId="show-1" />);
    expect(screen.getByText('Style: Field Guide')).toBeInTheDocument();
  });

  it('saves through the style write and marks the unpublished style Draft', async () => {
    show.current = {
      ...show.current,
      experienceIsPublished: true,
      experiencePublishedStyle: 'fieldGuide',
    };
    const { user } = render(<ShowStyleControl showId="show-1" />);
    expect(screen.queryByText('Draft')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Change style' }));
    await user.click(await screen.findByRole('button', { name: /^Heritage/ }));
    await user.click(screen.getByRole('button', { name: 'Save Heritage' }));

    await waitFor(() =>
      expect(save).toHaveBeenCalledWith({
        show: show.current,
        style: 'heritage',
        ownerId: 'user-1',
      })
    );
    expect(await screen.findByText('Style: Heritage')).toBeInTheDocument();
    expect(screen.getByText('Draft')).toBeInTheDocument();
    expect(screen.getByText('Exhibitors see Field Guide.')).toBeInTheDocument();
  });

  it('leaves the next show alone when a save finishes after switching shows', async () => {
    let fail: (error: Error) => void = () => {};
    save.mockReturnValue(new Promise<void>((_, reject) => (fail = reject)));
    const { user, rerender } = render(<ShowStyleControl showId="show-1" />);
    await user.click(screen.getByRole('button', { name: 'Change style' }));
    await user.click(await screen.findByRole('button', { name: /^Heritage/ }));
    await user.click(screen.getByRole('button', { name: 'Save Heritage' }));

    rerender(<ShowStyleControl showId="show-2" />);
    await act(async () => fail(new Error('lost')));

    expect(screen.getByText('Style: Poster')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
