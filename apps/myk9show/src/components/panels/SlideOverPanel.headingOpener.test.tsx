import { useEffect, useRef, useState } from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@/test/utils/testUtils';
import { SlideOverPanel } from './SlideOverPanel';

function Harness() {
  const [open, setOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => headingRef.current?.focus(), []);
  return (
    <>
      <h2 tabIndex={-1} ref={headingRef}>
        Dogs
      </h2>
      <input aria-label="Dog search" ref={searchRef} />
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      <SlideOverPanel
        open={open}
        onClose={() => setOpen(false)}
        title="Exhibitor"
        returnFocusFallbackRef={searchRef}
      >
        <p>Panel</p>
      </SlideOverPanel>
    </>
  );
}

describe('SlideOverPanel opened while a page heading has focus', () => {
  // MYK9-3327: the wizard focuses the step heading before the arrival panel opens.
  it('returns focus to the fallback, not the heading', async () => {
    const { user } = render(<Harness />);
    const heading = screen.getByRole('heading', { name: 'Dogs' });
    expect(heading).toHaveFocus();
    // Open without moving focus, as an arrival does.
    screen.getByRole('button', { name: 'Open' }).click();
    const dialog = await screen.findByRole('dialog');
    // The panel takes focus once its opening animation ends; Escape comes after that.
    await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement));

    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Dog search' })).toHaveFocus());
  });
});
