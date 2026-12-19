import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { WaitlistCountLink } from '../WaitlistCountLink';

describe('MYK9-3186 — the waitlist count on Entry Forms', () => {
  it('says how many are on the waitlist and links to the Waitlist list', () => {
    render(<WaitlistCountLink showId="show-1" count={8} />);
    const link = screen.getByRole('link', { name: '8 on the waitlist' });
    expect(link).toHaveAttribute('href', '/shows/show-1/entries?tab=exceptions&exception=waitlist');
  });

  it('renders nothing when the waitlist is empty', () => {
    render(<WaitlistCountLink showId="show-1" count={0} />);
    expect(screen.queryByTestId('waitlist-count')).not.toBeInTheDocument();
  });

  it('renders nothing while the count is unread', () => {
    render(<WaitlistCountLink showId="show-1" count={undefined} />);
    expect(screen.queryByTestId('waitlist-count')).not.toBeInTheDocument();
  });
});
