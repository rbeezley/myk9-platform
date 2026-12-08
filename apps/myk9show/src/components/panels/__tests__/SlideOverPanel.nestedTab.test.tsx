import { useState } from 'react';
import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { SlideOverPanel } from '../SlideOverPanel';

// MYK9-2863: a panel opened over another (a batch review over the scheduled-email settings) is
// inside the outer panel's DOM and registers its key listener after the outer one. The outer
// panel's Tab trap must not act while it is not topmost, or Tab from the review's last control
// lands on the settings panel's Close button.
// A stable onClose keeps the outer panel's key listener registered before the inner one's.
const keepOpen = () => {};

function Host() {
  const [innerOpen, setInnerOpen] = useState(false);
  return (
    <SlideOverPanel open onClose={keepOpen} title="Outer">
      <button type="button" onClick={() => setInnerOpen(true)}>
        Open review
      </button>
      <SlideOverPanel open={innerOpen} onClose={() => setInnerOpen(false)} title="Inner">
        <button type="button">Last control</button>
      </SlideOverPanel>
    </SlideOverPanel>
  );
}

describe('SlideOverPanel nested focus trap', () => {
  it('keeps Tab inside the topmost panel', async () => {
    const { user } = render(<Host />);
    await user.click(screen.getByRole('button', { name: 'Open review' }));
    const inner = await screen.findByRole('dialog', { name: 'Inner' });
    within(inner).getByRole('button', { name: 'Last control' }).focus();

    await user.tab();

    expect(inner).toContainElement(document.activeElement as HTMLElement);
  });
});
