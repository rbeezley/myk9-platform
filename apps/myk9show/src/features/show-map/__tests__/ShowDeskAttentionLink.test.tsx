import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { render } from '@/test/utils/testUtils';

import type { ShowAttention } from '../showAttention';
import { ShowDeskAttentionLink } from '../ShowDeskAttentionLink';

function attention(overrides: Partial<ShowAttention>): ShowAttention {
  return {
    items: [],
    count: 0,
    incomplete: false,
    countLabel: '0',
    urgentIncidents: 0,
    blockerCount: 0,
    ...overrides,
  };
}

describe('ShowDeskAttentionLink (MYK9-3254)', () => {
  it('draws nothing when nothing waits and every check ran', () => {
    const { container } = render(<ShowDeskAttentionLink showId="s1" attention={attention({})} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('says how many and opens the Needs Attention tab', () => {
    render(
      <ShowDeskAttentionLink
        showId="s1"
        attention={attention({ count: 3, countLabel: '3', blockerCount: 1 })}
      />
    );
    expect(screen.getByText('3 things need attention across the show.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Needs Attention' })).toHaveAttribute(
      'href',
      '/shows/s1/attention'
    );
  });

  it('says "1 thing needs" for one, and a floor with a plus when checks could not run', () => {
    const { rerender } = render(
      <ShowDeskAttentionLink showId="s1" attention={attention({ count: 1, countLabel: '1' })} />
    );
    expect(screen.getByText('1 thing needs attention across the show.')).toBeInTheDocument();
    rerender(
      <ShowDeskAttentionLink
        showId="s1"
        attention={attention({ count: 2, countLabel: '2+', incomplete: true })}
      />
    );
    expect(screen.getByText('2+ things need attention across the show.')).toBeInTheDocument();
  });

  it('never reads as calm when nothing could be read', () => {
    render(
      <ShowDeskAttentionLink
        showId="s1"
        attention={attention({ countLabel: '?', incomplete: true })}
      />
    );
    expect(screen.getByText(/some checks could not run/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Needs Attention' })).toBeInTheDocument();
  });
});
