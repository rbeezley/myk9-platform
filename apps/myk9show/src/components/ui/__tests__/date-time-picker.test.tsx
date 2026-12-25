import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { DateTimePicker } from '../date-time-picker';

describe('DateTimePicker (MYK9-3503)', () => {
  it('closes the calendar once a day is picked', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<DateTimePicker defaultMonth={new Date(2026, 4, 1)} onChange={onChange} />);

    await user.click(screen.getByRole('button', { name: /pick a date/i }));
    await user.click(screen.getByRole('button', { name: /May 11th, 2026/i }));

    expect(onChange).toHaveBeenCalledWith(new Date(2026, 4, 11, 8, 0));
    await waitFor(() => expect(screen.queryByRole('grid')).not.toBeInTheDocument());
  });

  it('keeps the date when the selected day is clicked again', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<DateTimePicker value={new Date(2026, 4, 11, 9, 30)} onChange={onChange} />);

    await user.click(screen.getByRole('button', { name: /May 11, 2026/i }));
    await user.click(screen.getByRole('button', { name: /May 11th, 2026/i }));

    expect(onChange).toHaveBeenLastCalledWith(new Date(2026, 4, 11, 9, 30));
    await waitFor(() => expect(screen.queryByRole('grid')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: /May 11, 2026/i })).toBeInTheDocument();
  });
});
