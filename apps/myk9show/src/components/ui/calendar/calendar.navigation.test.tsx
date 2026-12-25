import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { Calendar } from './calendar';

const arrows = () => screen.queryAllByRole('button', { name: /(previous|next) month/i });
const grids = () => screen.getAllByRole('grid').map(grid => grid.getAttribute('aria-label'));

describe('Calendar month arrows (MYK9-3503)', () => {
  it.each([1, 2])('draws one pair of arrows with %i month(s)', numberOfMonths => {
    render(<Calendar defaultMonth={new Date(2026, 4, 1)} numberOfMonths={numberOfMonths} />);

    expect(arrows().map(button => button.getAttribute('aria-label'))).toEqual([
      'Previous Month',
      'Next Month',
    ]);
  });

  it('keeps focus on an arrow after it is pressed', async () => {
    const user = userEvent.setup();
    render(<Calendar defaultMonth={new Date(2026, 4, 1)} />);

    await user.click(screen.getByRole('button', { name: 'Next Month' }));

    expect(screen.getByRole('button', { name: 'Next Month' })).toHaveFocus();
  });

  it('steps one month at a time with two months shown', async () => {
    const onMonthChange = vi.fn();
    const user = userEvent.setup();
    render(
      <Calendar
        defaultMonth={new Date(2026, 4, 1)}
        numberOfMonths={2}
        onMonthChange={onMonthChange}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Next Month' }));
    expect(onMonthChange).toHaveBeenLastCalledWith(new Date(2026, 5, 1));
    expect(grids()).toEqual(['June 2026', 'July 2026']);

    await user.click(screen.getByRole('button', { name: 'Previous Month' }));
    expect(grids()).toEqual(['May 2026', 'June 2026']);
  });

  it('keeps the chosen month under the second month’s own dropdown', async () => {
    const user = userEvent.setup();
    render(<Calendar defaultMonth={new Date(2026, 4, 1)} numberOfMonths={2} />);

    const secondMonth = screen.getAllByRole('combobox')[2]!;
    await user.selectOptions(secondMonth, 'September');

    expect(grids()).toEqual(['August 2026', 'September 2026']);
  });
});
