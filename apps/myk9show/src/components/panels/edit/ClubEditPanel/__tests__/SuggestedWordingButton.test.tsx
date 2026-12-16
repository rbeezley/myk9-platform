import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@/test/utils/testUtils';
import { SuggestedWordingButton } from '../SuggestedWordingButton';

describe('SuggestedWordingButton (MYK9-3127)', () => {
  it('fills an empty field on the first click', () => {
    const onUse = vi.fn();
    render(
      <SuggestedWordingButton label="Use suggested wording" value={null} scope="t1" onUse={onUse} />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Use suggested wording' }));
    expect(onUse).toHaveBeenCalledTimes(1);
  });

  it('asks before replacing text the club already wrote', () => {
    const onUse = vi.fn();
    render(
      <SuggestedWordingButton
        label="Use suggested wording"
        value="Own text"
        scope="t1"
        onUse={onUse}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Use suggested wording' }));
    expect(onUse).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Click again to replace what is written' }));
    expect(onUse).toHaveBeenCalledTimes(1);
  });

  it('forgets the confirmation when the template or the text changes', () => {
    const onUse = vi.fn();
    const { rerender } = render(
      <SuggestedWordingButton
        label="Use suggested wording"
        value="Own text"
        scope="t1"
        onUse={onUse}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Use suggested wording' }));
    rerender(
      <SuggestedWordingButton
        label="Use suggested wording"
        value="Other text"
        scope="t2"
        onUse={onUse}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Use suggested wording' }));
    expect(onUse).not.toHaveBeenCalled();
    rerender(
      <SuggestedWordingButton
        label="Use suggested wording"
        value="Edited"
        scope="t2"
        onUse={onUse}
      />
    );
    expect(screen.getByRole('button', { name: 'Use suggested wording' })).toBeInTheDocument();
  });
});
