import { afterEach, describe, it, expect, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';

vi.mock('@/components/ui/tabs', () => import('./mockTabs'));

import { PrimaryTabs, TabsContent } from '../PrimaryTabs';
import type { PrimaryTabDef } from '../PrimaryTabs';

const SIX: PrimaryTabDef[] = [
  { id: 'desk', label: 'Show Desk' },
  { id: 'attention', label: 'Needs Attention', count: 15 },
  { id: 'entries', label: 'Entry Forms' },
  { id: 'finish', label: 'Finish' },
  { id: 'reports', label: 'Reports' },
  { id: 'about', label: 'Details' },
];

const spies: Array<{ mockRestore: () => void }> = [];

/**
 * jsdom lays nothing out: give every element a width, and the strip its own. Only these spies are
 * restored (the shared test setup holds module-wide mocks that restoreAllMocks would undo).
 */
function stubWidths(tabWidth: number, stripWidth: number) {
  restoreWidths();
  spies.push(
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(tabWidth),
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(stripWidth)
  );
}

function restoreWidths() {
  while (spies.length > 0) spies.pop()?.mockRestore();
}

function renderSix(props: { wrapRows?: boolean } = {}) {
  return render(
    <PrimaryTabs tabs={SIX} value="entries" onValueChange={vi.fn()} fit snug {...props}>
      <TabsContent value="entries">content</TabsContent>
    </PrimaryTabs>
  );
}

function strip(): HTMLElement {
  return screen.getByRole('tablist').parentElement as HTMLElement;
}

afterEach(() => {
  restoreWidths();
});

// Owner, 2026-12-21: with enlarged text the six show tabs wrap into three columns, then two,
// all visible in order; one row while they fit; never a sideways scroll or a More menu.
describe('PrimaryTabs wrapRows', () => {
  it('keeps the single snug row while the tabs fit', () => {
    stubWidths(50, 343);
    renderSix({ wrapRows: true });
    expect(strip()).toHaveAttribute('data-tab-layout', 'row');
    const list = screen.getByRole('tablist');
    expect(list).not.toHaveClass('max-lg:grid');
    expect(list).toHaveClass('max-[359px]:min-[310px]:justify-around');
  });

  // MYK9-3589: a desktop screen beside docked Help picks a grid layout but shows one `lg` row.
  it('keeps the grid line break out of the desktop row', () => {
    stubWidths(100, 320);
    renderSix({ wrapRows: true });
    const counted = screen.getByRole('tab', { name: /Needs Attention/ });
    expect(counted.querySelector('[aria-hidden="true"].basis-full')).toHaveClass('lg:hidden');
  });

  it('wraps into three equal columns, then two, with every tab in order', () => {
    stubWidths(100, 320);
    const { unmount } = renderSix({ wrapRows: true });
    expect(strip()).toHaveAttribute('data-tab-layout', 'cols3');
    const list = screen.getByRole('tablist');
    expect(list).toHaveClass('max-lg:grid', 'max-lg:grid-cols-3', 'max-lg:auto-rows-fr');
    // The snug single-row rules stand down in the grid.
    expect(list).not.toHaveClass('max-[359px]:min-[310px]:justify-around');
    expect(screen.getAllByRole('tab').map(t => t.textContent)).toEqual([
      'Show Desk',
      'Needs Attention15',
      'Entry Forms',
      'Finish',
      'Reports',
      'Details',
    ]);
    unmount();

    stubWidths(150, 320);
    renderSix({ wrapRows: true });
    expect(strip()).toHaveAttribute('data-tab-layout', 'cols2');
    expect(screen.getByRole('tablist')).toHaveClass('max-lg:grid-cols-2');
  });

  it('marks the selected cell with a tint and a filled count beside its label', () => {
    stubWidths(100, 320);
    renderSix({ wrapRows: true });
    const selected = screen.getByRole('tab', { name: /Entry Forms/ });
    expect(selected).toHaveClass('max-lg:aria-selected:bg-primary/10', 'max-lg:border-b-[3px]');
    const count = within(screen.getByRole('tab', { name: /Needs Attention/ })).getByText('15');
    expect(count).toHaveClass('max-lg:bg-primary', 'max-lg:!static', 'max-lg:!text-[0.85em]');
  });

  it('measures a copy that screen readers skip, with a stand-in as wide as the widest count', () => {
    stubWidths(100, 320);
    renderSix({ wrapRows: true });
    const mirror = strip().querySelector('[aria-hidden="true"]') as HTMLElement;
    expect(mirror).not.toBeNull();
    // A count loading or growing can't change the measured widths, so it never moves the layout.
    expect(within(mirror).getAllByText('99+')).toHaveLength(2);
    expect(within(mirror).queryByText('15')).toBeNull();
    expect(screen.getAllByRole('tab')).toHaveLength(6);
  });

  // Owner, 2026-12-21: no layout shift when the count loads. The count arrives after the first
  // paint and is dropped at zero, so a tab that may carry one keeps its room without it.
  it('keeps the count room on a reserveCount tab before any count arrives', () => {
    stubWidths(100, 320);
    const waiting = SIX.map(tab =>
      tab.id === 'attention' ? { id: tab.id, label: tab.label, reserveCount: true } : tab
    );
    const { rerender } = render(
      <PrimaryTabs tabs={waiting} value="entries" onValueChange={vi.fn()} fit snug wrapRows>
        <TabsContent value="entries">content</TabsContent>
      </PrimaryTabs>
    );
    const attention = screen.getByRole('tab', { name: 'Needs Attention' });
    const placeholder = within(attention).getByTestId('tab-count-placeholder');
    expect(placeholder).toHaveAttribute('aria-hidden', 'true');
    expect(placeholder).toHaveClass('invisible', 'max-lg:!text-[0.85em]');
    // The counted tab's corner band and the grid's own count line are there with no count.
    expect(attention).toHaveClass('max-sm:pt-5', 'max-lg:!pt-1.5');
    expect(attention.querySelector('.basis-full')).not.toBeNull();
    // The measured copy (a row and a grid group) already holds the widest count.
    const mirror = strip().querySelector('[aria-hidden="true"]') as HTMLElement;
    expect(within(mirror).getAllByText('99+')).toHaveLength(2);

    rerender(
      <PrimaryTabs
        tabs={waiting.map(tab => (tab.id === 'attention' ? { ...tab, count: 15 } : tab))}
        value="entries"
        onValueChange={vi.fn()}
        fit
        snug
        wrapRows
      >
        <TabsContent value="entries">content</TabsContent>
      </PrimaryTabs>
    );
    const counted = screen.getByRole('tab', { name: /Needs Attention/ });
    expect(within(counted).queryByTestId('tab-count-placeholder')).toBeNull();
    expect(within(counted).getByText('15')).toHaveClass('max-lg:bg-primary');
  });

  it('is off unless asked: no copy, no layout attribute, the plain fit strip', () => {
    stubWidths(100, 320);
    renderSix();
    expect(strip()).not.toHaveAttribute('data-tab-layout');
    expect(strip().querySelector('[aria-hidden="true"]')).toBeNull();
    expect(screen.getByRole('tablist')).not.toHaveClass('max-lg:grid');
  });
});
