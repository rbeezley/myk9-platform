import { describe, expect, it, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';
import { ContinueEntryPrompt } from './ContinueEntryPrompt';
import { useShowStore } from '@/store/showStore';
import { draftKey, draftMetadataKey } from '@/hooks/draftStorageKeys';

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ user: { id: 'u1' } }),
}));

describe('ContinueEntryPrompt (MYK9-3176)', () => {
  beforeEach(() => {
    localStorage.clear();
    useShowStore.setState({ shows: [{ id: 's-1', name: 'Blue Sky Scent Work' } as never] });
  });

  it('renders nothing without a saved entry', () => {
    render(<ContinueEntryPrompt />);
    expect(screen.queryByTestId('cart-continue-entry')).toBeNull();
  });

  it('links back to the wizard for the saved show, naming it', () => {
    const metadata = {
      id: 'a',
      showId: 's-1',
      userId: 'u1',
      timestamp: 1,
      stepCompleted: 'class-selection',
      title: 't',
      preview: '1 dog, 2 classes',
    };
    localStorage.setItem(
      draftKey('registration-draft', 's-1', 'u1', 'a'),
      JSON.stringify({ metadata, data: { selectedDogs: ['d1'] } })
    );
    localStorage.setItem(
      draftMetadataKey('registration-draft', 's-1', 'u1'),
      JSON.stringify([metadata])
    );
    render(<ContinueEntryPrompt />);
    const link = screen.getByRole('link', { name: 'Continue entry for Blue Sky Scent Work' });
    expect(link).toHaveAttribute('href', '/shows/s-1/register');
  });

  it('lets the exhibitor discard the saved entry', async () => {
    const metadata = {
      id: 'a',
      showId: 's-1',
      userId: 'u1',
      timestamp: 1,
      stepCompleted: 'class-selection',
      title: 't',
      preview: '1 dog',
    };
    localStorage.setItem(
      draftKey('registration-draft', 's-1', 'u1', 'a'),
      JSON.stringify({ metadata, data: { selectedDogs: ['d1'] } })
    );
    localStorage.setItem(
      draftMetadataKey('registration-draft', 's-1', 'u1'),
      JSON.stringify([metadata])
    );
    render(<ContinueEntryPrompt />);
    await userEvent.click(screen.getByRole('button', { name: 'Discard this entry' }));
    expect(screen.queryByTestId('cart-continue-entry')).toBeNull();
    expect(localStorage.getItem(draftKey('registration-draft', 's-1', 'u1', 'a'))).toBeNull();
  });
});
