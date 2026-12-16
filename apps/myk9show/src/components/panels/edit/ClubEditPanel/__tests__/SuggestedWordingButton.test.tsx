import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@/test/utils/testUtils';
import { SuggestedWordingButton } from '../SuggestedWordingButton';

describe('SuggestedWordingButton (MYK9-3127)', () => {
  it('fills an empty field on the first click', () => {
    const onUse = vi.fn();
    render(<SuggestedWordingButton label="Use suggested wording" hasText={false} onUse={onUse} />);
    fireEvent.click(screen.getByRole('button', { name: 'Use suggested wording' }));
    expect(onUse).toHaveBeenCalledTimes(1);
  });

  it('asks before replacing text the club already wrote', () => {
    const onUse = vi.fn();
    render(<SuggestedWordingButton label="Use suggested wording" hasText onUse={onUse} />);
    fireEvent.click(screen.getByRole('button', { name: 'Use suggested wording' }));
    expect(onUse).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Click again to replace what is written' }));
    expect(onUse).toHaveBeenCalledTimes(1);
  });
});
