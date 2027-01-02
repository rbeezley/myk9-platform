import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import type { ResultFilter } from '@/components/dogs/DogDetails/Statistics/resultFilter';
import StatisticsSection from './StatisticsSection';

vi.mock('@/components/dogs/DogDetails/Statistics/PerformanceStatisticsSection', () => ({
  default: ({ onSelect }: { onSelect: (filter: ResultFilter) => void }) => (
    <button type="button" onClick={() => onSelect({ kind: 'element', value: 'Exterior' })}>
      Exterior bar
    </button>
  ),
}));
vi.mock('@/components/dogs/DogDetails/Competitions/PastResults/PastResultsSection', () => ({
  default: ({ filter }: { filter?: ResultFilter | null }) => (
    <div>list shows {filter?.value ?? 'everything'}</div>
  ),
}));

describe('StatisticsSection (MYK9-3910)', () => {
  it('narrows the list from a bar, scrolls to it, and clears', async () => {
    const scrollIntoView = vi.fn();
    window.HTMLElement.prototype.scrollIntoView = scrollIntoView;
    render(<StatisticsSection dogId="dog-1" isPremium={false} locked={false} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Exterior bar' }));
    expect(await screen.findByText('list shows Exterior')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Exterior results' })).toBeInTheDocument();
    expect(scrollIntoView).toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Show all results' }));
    expect(screen.getByText('list shows everything')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Exterior bar' }));
    fireEvent.click(screen.getByRole('button', { name: 'See every result' }));
    expect(screen.getByText('list shows everything')).toBeInTheDocument();
  });
});
