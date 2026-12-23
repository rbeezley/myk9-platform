/** MYK9-3430 — retrying must not throw a keyboard user's focus away. */

import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import userEvent from '@testing-library/user-event';
import { JudgeNamesNotice } from '../JudgeNamesNotice';

describe('JudgeNamesNotice', () => {
  it('keeps the button focusable while retrying and ignores a second press', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    render(<JudgeNamesNotice unavailable retrying onRetry={onRetry} />);

    const button = screen.getByRole('button', { name: 'Retrying…' });
    await user.tab();
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute('aria-disabled', 'true');
    await user.keyboard('{Enter}');
    expect(onRetry).not.toHaveBeenCalled();
  });

  it('keeps the focus on a confirmation once a retry succeeds', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <JudgeNamesNotice unavailable retrying={false} onRetry={vi.fn()} />
    );
    await user.click(screen.getByRole('button', { name: 'Try again to load judge names' }));
    rerender(<JudgeNamesNotice unavailable={false} retrying={false} onRetry={vi.fn()} />);

    expect(screen.getByText('Judge names are showing now.').closest('[tabindex]')).toHaveFocus();
  });

  it('leaves the focus alone when the person has moved on', async () => {
    const user = userEvent.setup();
    const page = (unavailable: boolean) => (
      <>
        <JudgeNamesNotice unavailable={unavailable} retrying={false} onRetry={vi.fn()} />
        <button type="button">A class</button>
      </>
    );
    const { rerender } = render(page(true));
    await user.click(screen.getByRole('button', { name: 'Try again to load judge names' }));
    await user.click(screen.getByRole('button', { name: 'A class' }));
    rerender(page(false));

    expect(screen.getByRole('button', { name: 'A class' })).toHaveFocus();
  });

  it('says nothing when names were never missing', () => {
    render(<JudgeNamesNotice unavailable={false} retrying={false} onRetry={vi.fn()} />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
