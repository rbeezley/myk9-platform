import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { AdditionalDetails } from '@/components/shows/overview/AdditionalDetails';
import type { Show } from '@/types/show-types';

describe('AdditionalDetails', () => {
  it('does not show a saved per-dog cap (MYK9-3673: nothing enforces it)', () => {
    const { container } = render(<AdditionalDetails show={{ maxEntriesPerDog: 3 } as Show} />);
    expect(container.firstElementChild).toBeNull();
  });

  it('renders max total entries', () => {
    render(<AdditionalDetails show={{ maxTotalEntries: 100 } as Show} />);
    expect(screen.getByText('Show entry limit')).toBeInTheDocument();
    expect(screen.getByText('100')).toBeInTheDocument();
  });

  it('no longer shows a non-owner handlers setting (MYK9-2222: nothing can set it)', () => {
    const { container } = render(
      <AdditionalDetails show={{ allowNonOwnerHandlers: true } as Show} />
    );
    expect(screen.queryByText('Non-Owner Handlers')).toBeNull();
    expect(container.firstElementChild).toBeNull();
  });

  it('returns null when no additional details exist', () => {
    const { container } = render(<AdditionalDetails show={{} as Show} />);
    expect(container.firstElementChild).toBeNull();
  });
});
