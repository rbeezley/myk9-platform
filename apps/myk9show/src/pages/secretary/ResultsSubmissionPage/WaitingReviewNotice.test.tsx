import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';

import { render } from '@/test/utils/testUtils';
import { WaitingReviewNotice } from './WaitingReviewNotice';

describe('WaitingReviewNotice', () => {
  it('says the entries wait for review and links to the same review Show Desk opens', () => {
    render(<WaitingReviewNotice showId="show-1" count={2} />);

    expect(screen.getByText(/2 entries are still waiting for review/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Review 2 entries' })).toHaveAttribute(
      'href',
      '/shows/show-1/entries?mode=review&attention=pending'
    );
  });
});
