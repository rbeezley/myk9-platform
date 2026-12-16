import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@/test/utils/testUtils';
import { SuggestedWordingButton } from '../SuggestedWordingButton';

describe('SuggestedWordingButton (MYK9-3127)', () => {
  it('fills an empty field on one click', () => {
    const onUse = vi.fn();
    render(<SuggestedWordingButton label="Use suggested wording" value={null} onUse={onUse} />);
    fireEvent.click(screen.getByRole('button', { name: 'Use suggested wording' }));
    expect(onUse).toHaveBeenCalledTimes(1);
  });

  it('is hidden once the club has written anything, so it cannot overwrite it', () => {
    render(
      <SuggestedWordingButton label="Use suggested wording" value="Own text" onUse={vi.fn()} />
    );
    expect(screen.queryByRole('button')).toBeNull();
  });
});
