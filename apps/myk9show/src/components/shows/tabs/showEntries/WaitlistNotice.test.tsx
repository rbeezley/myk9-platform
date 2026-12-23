import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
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

  it('sends an offered spot to My Shows, on that offer', () => {
    mocks.places = [{ id: 'w-1', status: 'offered' }];
    render(<WaitlistNotice showId="show-1" />);

    expect(
      screen.getByText('Your waitlist offer for this show is on My Shows.')
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View on My Shows' })).toHaveAttribute(
      'href',
      '/exhibitor/entries?waitlistOffer=w-1'
    );
    expect(screen.queryByRole('button', { name: /pay|decline/i })).not.toBeInTheDocument();
  });

  it('counts waiting places', () => {
    mocks.places = [{ id: 'w-1', status: 'waiting' }];
    render(<WaitlistNotice showId="show-1" />);

    expect(
      screen.getByText('You are on the waitlist for 1 class in this show.')
    ).toBeInTheDocument();
  });

  it('still says there is an offer when the wait list has not answered', () => {
    render(<WaitlistNotice showId="show-1" holdsSpot />);

    expect(
      screen.getByText('Your waitlist offer for this show is on My Shows.')
    ).toBeInTheDocument();
  });

  it('says so when the wait list could not be read', () => {
    mocks.error = new Error('offline');
    render(<WaitlistNotice showId="show-1" />);

    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
