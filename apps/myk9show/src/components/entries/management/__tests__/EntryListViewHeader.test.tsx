/** Entry forms, the Check-in desk and the Waitlist share one switch (MYK9-3588, MYK9-3712). */
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { EntryListViewHeader } from '../EntryListViewHeader';

describe('EntryListViewHeader', () => {
  it('offers the Check-in desk from the entry forms, whatever the date', () => {
    render(
      <EntryListViewHeader showId="show-1" state={{ tab: 'registrations', exception: 'pulls' }} />
    );
    expect(screen.getByRole('link', { name: 'Entry forms' })).toHaveAttribute(
      'aria-current',
      'page'
    );
    expect(screen.getByRole('link', { name: 'Check-in desk' })).toHaveAttribute(
      'href',
      '/shows/show-1/entries?tab=exceptions&exception=check-in'
    );
  });

  it('leaves the other lists their way back, and no switch', () => {
    render(
      <EntryListViewHeader showId="show-1" state={{ tab: 'exceptions', exception: 'move-ups' }} />
    );
    expect(screen.getByRole('link', { name: 'Back to entry forms' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Check-in desk' })).not.toBeInTheDocument();
  });
});
