import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { ShowHeader } from '../ShowHeader';

function renderHeader(phoneStatusWord?: string) {
  render(
    <MemoryRouter>
      <ShowHeader
        name="Test Show"
        entryCount={3}
        controls={<button type="button">Save for show day</button>}
        status={<span>status line</span>}
        statusOnOwnRow
        {...(phoneStatusWord ? { phoneStatusWord } : {})}
      />
    </MemoryRouter>
  );
}

describe('ShowHeader on a phone (MYK9-3276)', () => {
  it('puts the plain status word on the facts line and lets the status share the device row', () => {
    renderHeader('Published');
    expect(screen.getByText('Published')).toHaveClass('sm:hidden');
    expect(screen.getByText('Published').parentElement).toContainElement(
      screen.getByText('3\u00a0entries', { normalizer: text => text })
    );
    expect(screen.getByText('status line').parentElement).toHaveClass('max-sm:w-auto');
  });

  it('keeps the status on its own row while it holds a button', () => {
    renderHeader();
    expect(screen.queryByText('Published')).toBeNull();
    expect(screen.getByText('status line').parentElement).not.toHaveClass('max-sm:w-auto');
  });
});
