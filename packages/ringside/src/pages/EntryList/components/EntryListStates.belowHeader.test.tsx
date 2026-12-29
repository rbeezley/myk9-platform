/**
 * MYK9-3182: the host's row under the header (the unread strip) shows on every entry list path:
 * right after Up on the empty and not-on-device screens, and outside the sticky header on the list.
 */
import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { EntryListEmptyState, EntryListNotOnDeviceState } from './EntryListStates';

const common = {
  up: { label: 'Classes', to: '/at-show/show-1' },
  onUp: vi.fn(),
  onGoBack: vi.fn(),
  belowHeader: <div data-testid="host-row">Messages and announcements (2)</div>,
};

function expectAfterUp() {
  const up = screen.getByRole('button', { name: 'Classes' });
  const row = screen.getByTestId('host-row');
  expect(up.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(row.parentElement).toBe(up.parentElement);
}

describe('entry list states: belowHeader slot', () => {
  it('renders after Up on the empty state', () => {
    render(<EntryListEmptyState {...common} description="None yet" />);
    expectAfterUp();
  });

  it('renders after Up on the not-on-device state', () => {
    render(<EntryListNotOnDeviceState {...common} action={null} />);
    expectAfterUp();
  });

  it('renders the host next step on the empty state (MYK9-3717)', () => {
    render(<EntryListEmptyState {...common} description="None yet" action={<p>Next step</p>} />);
    expect(screen.getByText('Next step')).toBeInTheDocument();
  });

  it('renders nothing extra when the host passes no row', () => {
    render(<EntryListEmptyState {...common} belowHeader={undefined} description="None yet" />);
    expect(screen.queryByTestId('host-row')).toBeNull();
  });
});
