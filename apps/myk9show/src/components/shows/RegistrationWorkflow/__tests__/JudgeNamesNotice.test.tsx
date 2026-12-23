/** MYK9-3430 — retrying must not throw a keyboard user's focus away. */

import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import userEvent from '@testing-library/user-event';
import { JudgeNamesNotice } from '../JudgeNamesNotice';

describe('JudgeNamesNotice', () => {
  it('keeps the button focusable while retrying and ignores a second press', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    render(<JudgeNamesNotice retrying onRetry={onRetry} />);

    const button = screen.getByRole('button', { name: 'Retrying…' });
    await user.tab();
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute('aria-disabled', 'true');
    await user.keyboard('{Enter}');
    expect(onRetry).not.toHaveBeenCalled();
  });
});
