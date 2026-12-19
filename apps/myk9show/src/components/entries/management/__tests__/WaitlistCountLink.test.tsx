import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { WaitlistCountLink } from '../WaitlistCountLink';

const waiting = vi.hoisted(() => ({ value: null as { onWaitlist?: number } | null }));

vi.mock('@/features/waiting-for-you/useWaitlistWaiting', () => ({
  useWaitlistWaiting: () => waiting.value,
}));

describe('MYK9-3186 — the waitlist count on Entry Forms', () => {
  beforeEach(() => {
    waiting.value = null;
  });

  it('says how many are on the waitlist and links to the Waitlist list', () => {
    waiting.value = { onWaitlist: 8 };
    render(<WaitlistCountLink showId="show-1" />);
    const link = screen.getByRole('link', { name: '8 on the waitlist' });
    expect(link).toHaveAttribute('href', '/shows/show-1/entries?tab=exceptions&exception=waitlist');
  });

  it('renders nothing when the waitlist is empty', () => {
    waiting.value = { onWaitlist: 0 };
    render(<WaitlistCountLink showId="show-1" />);
    expect(screen.queryByTestId('waitlist-count')).not.toBeInTheDocument();
  });

  it('renders nothing while the count is unread', () => {
    render(<WaitlistCountLink showId="show-1" />);
    expect(screen.queryByTestId('waitlist-count')).not.toBeInTheDocument();
  });
});
