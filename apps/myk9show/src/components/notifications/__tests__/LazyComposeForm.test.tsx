import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@/test/utils/testUtils';
import { LazyComposeForm } from '../LazyComposeForm';

const chunk = vi.hoisted(() => ({ broken: true }));

vi.mock('../MessageCenterComposeForm', () => ({
  get MessageCenterComposeForm() {
    if (chunk.broken) throw new TypeError('Failed to fetch dynamically imported module');
    return () => <input aria-label="Subject" />;
  },
}));

describe('LazyComposeForm', () => {
  it('keeps a failed load inside the panel, then recovers and focuses the first field', async () => {
    const bodyRef = createRef<HTMLDivElement>();
    render(
      <div ref={bodyRef} tabIndex={-1}>
        <LazyComposeForm
          bodyRef={bodyRef}
          {...({} as Omit<React.ComponentProps<typeof LazyComposeForm>, 'bodyRef'>)}
        />
      </div>
    );
    bodyRef.current?.focus();

    expect(await screen.findByRole('alert', {}, { timeout: 5000 })).toHaveTextContent(
      'The message form did not load'
    );

    chunk.broken = false;
    const retry = screen.getByRole('button', { name: 'Try Again' });
    retry.focus();
    fireEvent.click(retry);
    expect(await screen.findByRole('textbox', { name: 'Subject' })).toHaveFocus();
  });
});
