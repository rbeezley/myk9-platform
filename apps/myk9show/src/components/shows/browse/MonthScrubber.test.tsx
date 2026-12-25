import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { act, fireEvent, render, screen } from '@/test/utils/testUtils';
import { MonthScrubber } from './MonthScrubber';
import type { Show } from '@/types/show-types';

const scrollIntoViewMock = vi.fn();

const MONTH_NAMES: Record<string, string> = {
  '01': 'January',
  '06': 'June',
  '09': 'September',
};

/**
 * jsdom has no layout. Give the named month tiles an offsetLeft (others sit at 0), every tile
 * a width of 80, and the strip the given visible and scrollable widths.
 */
function mockTileLayout(
  initial: Record<string, number>,
  stripWidth: number,
  stripScrollWidth = 1600
) {
  let positions = initial;
  const labelFor = (key: string) => `${MONTH_NAMES[key.slice(5)]} ${key.slice(0, 4)}`;
  const offsetLeft = vi
    .spyOn(HTMLElement.prototype, 'offsetLeft', 'get')
    .mockImplementation(function (this: HTMLElement) {
      const label = this.getAttribute('aria-label') ?? '';
      const key = Object.keys(positions).find(k => label.startsWith(labelFor(k)));
      return key ? positions[key] : 0;
    });
  const offsetWidth = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(80);
  const clientWidth = vi
    .spyOn(HTMLElement.prototype, 'clientWidth', 'get')
    .mockImplementation(function (this: HTMLElement) {
      return this.dataset.testid === 'month-scrubber' ? stripWidth : 0;
    });
  const scrollWidth = vi
    .spyOn(HTMLElement.prototype, 'scrollWidth', 'get')
    .mockImplementation(function (this: HTMLElement) {
      return this.dataset.testid === 'month-scrubber' ? stripScrollWidth : 0;
    });
  return {
    set(next: Record<string, number>) {
      positions = next;
    },
    restore() {
      offsetLeft.mockRestore();
      offsetWidth.mockRestore();
      clientWidth.mockRestore();
      scrollWidth.mockRestore();
    },
  };
}

function StatefulMonthScrubber({
  initialValue,
  onChange,
}: {
  initialValue: string;
  onChange: (key: string) => void;
}) {
  const [value, setValue] = useState(initialValue);

  return (
    <MonthScrubber
      shows={[]}
      value={value}
      onChange={key => {
        onChange(key);
        setValue(key);
      }}
    />
  );
}

describe('MonthScrubber', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-07T12:00:00Z'));
    scrollIntoViewMock.mockClear();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: scrollIntoViewMock,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ['2026-01', /January 2026/, 'ArrowRight', '2026-06'],
    ['2028-01', /January 2028/, 'ArrowLeft', '2027-09'],
  ] as const)(
    'keeps a valid bookmarked month visible and keyboard-reachable outside the rolling window (%s)',
    (month, label, direction, adjacentMonth) => {
      const onChange = vi.fn();

      render(<StatefulMonthScrubber initialValue={month} onChange={onChange} />);

      const radios = screen.getAllByRole('radio');
      const selected = screen.getByRole('radio', { name: label });
      expect(selected).toHaveAttribute('aria-checked', 'true');
      expect(radios.filter(radio => radio.tabIndex === 0)).toEqual([selected]);

      fireEvent.keyDown(selected, { key: direction });

      expect(onChange).toHaveBeenCalledWith(adjacentMonth);
      const next = screen.getByRole('radio', {
        name: adjacentMonth === '2026-06' ? /June 2026/ : /September 2027/,
      });
      expect(next).toHaveAttribute('aria-checked', 'true');
      expect(next).toHaveAttribute('tabindex', '0');
      expect(document.activeElement).toBe(next);
    }
  );

  it('scrolls a newly selected month into view after URL navigation changes the value', () => {
    const layout = mockTileLayout({ '2028-01': 900 }, 320);
    const { rerender } = render(<MonthScrubber shows={[]} value="2026-01" onChange={vi.fn()} />);
    const strip = screen.getByTestId('month-scrubber');
    strip.scrollLeft = 0;

    rerender(<MonthScrubber shows={[]} value="2028-01" onChange={vi.fn()} />);

    // The out-of-view month starts the strip, and only the strip scrolls, never the page.
    expect(strip.scrollLeft).toBe(900);
    expect(scrollIntoViewMock).not.toHaveBeenCalled();
    layout.restore();
  });

  it('does not scroll when show data changes and the selected month is already in view', () => {
    const layout = mockTileLayout({ '2026-09': 100 }, 320);
    const { rerender } = render(<MonthScrubber shows={[]} value="2026-09" onChange={vi.fn()} />);
    const strip = screen.getByTestId('month-scrubber');
    strip.scrollLeft = 40;

    rerender(<MonthScrubber shows={[]} value="2026-09" onChange={vi.fn()} />);

    expect(strip.scrollLeft).toBe(40);
    expect(scrollIntoViewMock).not.toHaveBeenCalled();
    layout.restore();
  });

  // MYK9-3299: tile widths settle after the first paint (counts arrive, the web font swaps in),
  // which moved the current month and left part of the previous month showing beside All.
  it('re-aligns on the current month when tile widths change after the first paint', () => {
    const layout = mockTileLayout({ '2026-09': 300 }, 320);
    const { rerender } = render(<MonthScrubber shows={[]} value="all" onChange={vi.fn()} />);
    const strip = screen.getByTestId('month-scrubber');
    expect(strip.scrollLeft).toBe(300);

    layout.set({ '2026-09': 348 });
    rerender(<MonthScrubber shows={[]} value="all" onChange={vi.fn()} />);

    expect(strip.scrollLeft).toBe(348);
    layout.restore();
  });

  it('re-aligns once web fonts finish loading', async () => {
    let fontsLoaded: () => void = () => {};
    const ready = new Promise<void>(resolve => {
      fontsLoaded = resolve;
    });
    Object.defineProperty(document, 'fonts', { configurable: true, value: { ready } });
    const layout = mockTileLayout({ '2026-09': 300 }, 320);
    render(<MonthScrubber shows={[]} value="all" onChange={vi.fn()} />);
    const strip = screen.getByTestId('month-scrubber');

    layout.set({ '2026-09': 336 });
    fontsLoaded();
    await act(async () => {
      await ready;
    });

    expect(strip.scrollLeft).toBe(336);
    layout.restore();
    Reflect.deleteProperty(document, 'fonts');
  });

  // MYK9-3299 at 1280 px: the strip cannot scroll as far as the current month, so the old
  // scroll stopped partway through the previous month.
  it('starts on a whole tile when the strip cannot scroll as far as the current month', () => {
    // Strip 545 wide, 320 visible: it can scroll at most 225, inside June (168 to 248).
    const layout = mockTileLayout({ '2026-06': 168, '2026-09': 252 }, 320, 545);

    render(<MonthScrubber shows={[]} value="all" onChange={vi.fn()} />);

    // Start on June, not 57 px into it.
    expect(screen.getByTestId('month-scrubber').scrollLeft).toBe(168);
    layout.restore();
  });

  it('keeps a selected month at the end of the strip fully in view rather than snapping back', () => {
    // September 2027 is the last tile (465 to 545). Snapping back to June would hide it.
    const layout = mockTileLayout({ '2026-06': 168, '2027-09': 465 }, 320, 545);

    render(<MonthScrubber shows={[]} value="2027-09" onChange={vi.fn()} />);

    expect(screen.getByTestId('month-scrubber').scrollLeft).toBe(225);
    layout.restore();
  });

  it('re-aligns when the strip or a tile resizes', () => {
    const callbacks: Array<() => void> = [];
    const original = global.ResizeObserver;
    global.ResizeObserver = vi.fn().mockImplementation(function (callback: () => void) {
      callbacks.push(callback);
      return { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() };
    });
    const layout = mockTileLayout({ '2026-09': 300 }, 320);
    render(<MonthScrubber shows={[]} value="all" onChange={vi.fn()} />);
    const strip = screen.getByTestId('month-scrubber');
    expect(callbacks.length).toBeGreaterThan(0);

    layout.set({ '2026-09': 352 });
    act(() => callbacks.at(-1)?.());

    expect(strip.scrollLeft).toBe(352);
    layout.restore();
    global.ResizeObserver = original;
  });

  it('leaves the strip where the visitor swiped it when the layout changes later', () => {
    const layout = mockTileLayout({ '2026-09': 300 }, 320);
    const { rerender } = render(<MonthScrubber shows={[]} value="all" onChange={vi.fn()} />);
    const strip = screen.getByTestId('month-scrubber');

    fireEvent.pointerDown(strip);
    strip.scrollLeft = 120;
    layout.set({ '2026-09': 348 });
    rerender(<MonthScrubber shows={[]} value="all" onChange={vi.fn()} />);

    expect(strip.scrollLeft).toBe(120);
    layout.restore();
  });

  it('lands on a newly chosen month again after the visitor swiped', () => {
    const layout = mockTileLayout({ '2026-09': 300, '2027-06': 1200 }, 320);
    const { rerender } = render(<MonthScrubber shows={[]} value="all" onChange={vi.fn()} />);
    const strip = screen.getByTestId('month-scrubber');

    fireEvent.pointerDown(strip);
    strip.scrollLeft = 0;
    rerender(<MonthScrubber shows={[]} value="2027-06" onChange={vi.fn()} />);

    expect(strip.scrollLeft).toBe(1200);
    layout.restore();
  });

  it('keeps ordinary month selection and labels at the project text token floor', () => {
    render(<MonthScrubber shows={[]} value="2026-09" onChange={vi.fn()} />);

    const selected = screen.getByRole('radio', { name: /September 2026/ });
    expect(selected).toHaveAttribute('aria-checked', 'true');
    expect(selected.querySelector('span')).toHaveClass('text-xs');
    expect(screen.getByText('upcoming')).toHaveClass('text-xs');
  });

  // MYK9-2989: All upcoming is pinned at the left, so the strip opens on the current month
  // beside it, not on the oldest past month.
  it('opens on the current month next to the pinned All upcoming tile', () => {
    const offsetLeft = vi
      .spyOn(HTMLElement.prototype, 'offsetLeft', 'get')
      .mockImplementation(function (this: HTMLElement) {
        return this.getAttribute('aria-label')?.startsWith('September 2026') ? 400 : 0;
      });
    const offsetWidth = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(80);

    render(<MonthScrubber shows={[]} value="all" onChange={vi.fn()} />);

    expect(screen.getByTestId('month-scrubber').scrollLeft).toBe(400);
    expect(screen.getByRole('radio', { name: /All upcoming/ })).not.toHaveClass('sticky');
    expect(screen.getByTestId('month-scrubber')).not.toContainElement(
      screen.getByRole('radio', { name: /All upcoming/ })
    );
    offsetLeft.mockRestore();
    offsetWidth.mockRestore();
  });

  it('tells phone visitors the strip scrolls for later months (MYK9-3180)', () => {
    render(<MonthScrubber shows={[]} value="all" onChange={vi.fn()} />);

    expect(screen.getByText('Swipe for later months')).toHaveClass('sm:hidden');
    expect(screen.getByRole('radiogroup')).not.toHaveTextContent('Swipe for later months');
  });
});

describe('MonthScrubber counts on a manager page (MYK9-3562)', () => {
  const show = (id: string, date: string) =>
    ({ id, startDate: date, endDate: date, status: 'published' }) as Show;
  const shows = [show('past', '2001-01-10'), show('next', '2999-01-10')];

  it('counts every show on All when the set includes past shows', () => {
    render(<MonthScrubber shows={shows} value="all" onChange={() => {}} countScope="all" />);
    expect(screen.getByRole('radio', { name: 'All, 2 shows' })).toHaveTextContent('2shows');
  });

  it('counts upcoming shows on All, and says so, otherwise', () => {
    render(<MonthScrubber shows={shows} value="all" onChange={() => {}} countScope="upcoming" />);
    expect(screen.getByRole('radio', { name: 'All upcoming, 1 show' })).toHaveTextContent(
      '1upcoming'
    );
  });
});
