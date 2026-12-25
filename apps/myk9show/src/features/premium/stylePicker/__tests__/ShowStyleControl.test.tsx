import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@/test/utils/testUtils';
import { ShowStyleControl } from '../ShowStyleControl';
import { setSavedStyle } from '../savedStyle';

const save = vi.hoisted(() => vi.fn());
const show = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));

vi.mock('@/features/premium/showStylePersistence', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/premium/showStylePersistence')>()),
  saveShowDraftStyle: save,
}));
vi.mock('@/hooks/useFastShowDetails', () => ({
  useFastShowDetails: () => ({ show: show.current, isLoading: false }),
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
});
