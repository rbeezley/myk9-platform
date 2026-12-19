import { describe, it, expect } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { ListToolbarLayout } from '../ListToolbarLayout';

const parts = {
  viewTabs: <div>views</div>,
  filterBar: <div>filters</div>,
  resultLine: <div>count</div>,
};

function order(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll('div > div > div, div > div:not(:has(div))'))
    .map(node => node.textContent ?? '')
    .filter(text => ['views', 'filters', 'applied', 'count'].includes(text))
    .filter((text, index, all) => text !== all[index - 1]);
}

describe('ListToolbarLayout', () => {
  it('stacks views, filters and count as before when no applied filters are passed', () => {
    const { container } = render(<ListToolbarLayout compact={false} {...parts} />);
    expect(order(container)).toEqual(['views', 'filters', 'count']);
    expect(screen.queryByText('applied')).not.toBeInTheDocument();
  });

  it('puts the applied filters between the controls and the count', () => {
    const { container } = render(
      <ListToolbarLayout compact={false} {...parts} appliedFilters={<div>applied</div>} />
    );
    expect(order(container)).toEqual(['views', 'filters', 'applied', 'count']);
  });

  it('keeps the applied filters below the single compact row', () => {
    const { container } = render(
      <ListToolbarLayout compact {...parts} appliedFilters={<div>applied</div>} />
    );
    expect(order(container)).toEqual(['filters', 'views', 'applied', 'count']);
  });

  it('lets the compact row wrap so search keeps a width floor without a select action', () => {
    render(<ListToolbarLayout compact {...parts} />);
    const slot = screen.getByText('filters').parentElement as HTMLElement;
    expect(screen.getAllByText('filters')).toHaveLength(1);
    expect(screen.getAllByText('views')).toHaveLength(1);
    expect(slot).toHaveClass('min-w-[12rem]');
    expect(slot.parentElement).toHaveClass('flex-wrap');
    expect(slot.parentElement).toContainElement(screen.getByText('views'));
  });

  it('puts the select action on the search row, in both widths', () => {
    for (const compact of [true, false]) {
      const { unmount } = render(
        <ListToolbarLayout compact={compact} {...parts} selectAction={<button>Select</button>} />
      );
      // filters sit in their own slot (a width floor beside a record); the row is that slot's parent.
      const slot = screen.getByText('filters').parentElement as HTMLElement;
      const row = slot.parentElement as HTMLElement;
      expect(row).toContainElement(screen.getByRole('button', { name: 'Select' }));
      expect(row.contains(screen.getByText('views'))).toBe(compact);
      // Beside a record the row wraps rather than squeezing search to nothing (MYK9-1267 review).
      expect(row).toHaveClass('flex-wrap');
      expect(slot.className.includes('min-w-[12rem]')).toBe(compact);
      unmount();
    }
  });

  it('keeps the select action mounted when the toolbar goes compact and back', () => {
    const { rerender } = render(
      <ListToolbarLayout compact={false} {...parts} selectAction={<button>Select</button>} />
    );
    const button = screen.getByRole('button', { name: 'Select' });
    rerender(<ListToolbarLayout compact {...parts} selectAction={<button>Select</button>} />);
    expect(screen.getByRole('button', { name: 'Select' })).toBe(button);
  });
});
