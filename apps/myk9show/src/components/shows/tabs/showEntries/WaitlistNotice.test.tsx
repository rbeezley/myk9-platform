import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { MY_WAITLIST_KEY } from '@/hooks/queries/useMyWaitlistEntries';
import { render } from '@/test/utils/testUtils';
import { WaitlistNotice } from './WaitlistNotice';

const mocks = vi.hoisted(() => ({
  places: [] as { id: string; status: string }[],
  error: null as Error | null,
}));
vi.mock('./useShowWaitlist', () => ({
  useShowWaitlist: () => ({ places: mocks.places, error: mocks.error, retry: vi.fn() }),
}));

describe('WaitlistNotice (MYK9-3365)', () => {
  beforeEach(() => {
    mocks.places = [];
    mocks.error = null;
  });

  it.each([
    ['a waiting place', [{ id: 'w-1', status: 'waiting' }], false],
    ['an offered spot', [{ id: 'w-1', status: 'offered' }], true],
    ['an offer the wait list has not caught up with', [], true],
  ])('points %s to My Shows without saying which it is', (_case, places, holdsSpot) => {
    mocks.places = places;
    render(<WaitlistNotice showId="show-1" holdsSpot={holdsSpot} />);

    expect(
      screen.getByText('Your waitlist status for this show is on My Shows.')
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View on My Shows' })).toHaveAttribute(
      'href',
      '/exhibitor/entries'
    );
    expect(screen.queryByRole('button', { name: /pay|decline/i })).not.toBeInTheDocument();
  });

  it('makes My Shows read the wait list again, not serve its cache', () => {
    const invalidate = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
    mocks.places = [{ id: 'w-1', status: 'offered' }];
    render(<WaitlistNotice showId="show-1" />);

    fireEvent.click(screen.getByRole('link', { name: 'View on My Shows' }));

    expect(invalidate).toHaveBeenCalledWith({ queryKey: MY_WAITLIST_KEY });
    invalidate.mockRestore();
  });

  it('says so when the wait list could not be read', () => {
    mocks.error = new Error('offline');
    render(<WaitlistNotice showId="show-1" />);

    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
