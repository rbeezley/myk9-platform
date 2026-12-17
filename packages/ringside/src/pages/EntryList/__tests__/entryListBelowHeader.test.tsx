/**
 * MYK9-3182: the host's row under the header (the unread strip) reaches every entry list path
 * the page renders: populated, empty, not on this device, and fetch error. A page-level render, so
 * dropping `belowHeader` on any early return fails here.
 */
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { EntryListPage } from '../EntryListPage';
import type { EntryListPageProps } from '../pageProps';
import { makeSingleClassProps } from './entryListParity.fixtures';

const row = <div data-testid="host-row">Messages and announcements (2)</div>;

function renderPage(props: EntryListPageProps) {
  render(
    <MemoryRouter>
      <EntryListPage {...props} context={{ ...props.context, belowHeader: row }} />
    </MemoryRouter>
  );
}

describe('EntryListPage belowHeader slot', () => {
  it('shows on the populated list, outside the sticky header', () => {
    renderPage(makeSingleClassProps({ entries: [{ id: 'e1', classId: 'class-a' }] }));
    expect(screen.getByTestId('host-row')).toBeInTheDocument();
    expect(screen.getByRole('banner')).not.toContainElement(screen.getByTestId('host-row'));
  });

  it('shows on the empty state, after Up', () => {
    renderPage(makeSingleClassProps({ entries: [], loaded: true }));
    expect(screen.getByText(/no entries yet/i)).toBeInTheDocument();
    const up = screen.getByRole('button', { name: 'Classes' });
    expect(
      up.compareDocumentPosition(screen.getByTestId('host-row')) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it('shows on the not-on-this-device state', () => {
    const base = makeSingleClassProps({ entries: [], loaded: true });
    renderPage({
      ...base,
      dataStatus: { ...base.dataStatus, notOnDevice: <span>Save for offline</span> },
    } as EntryListPageProps);
    expect(screen.getByText(/not on this device/i)).toBeInTheDocument();
    expect(screen.getByTestId('host-row')).toBeInTheDocument();
  });

  it('shows on the fetch error screen', () => {
    renderPage(makeSingleClassProps({ fetchError: new Error('offline') }));
    expect(screen.getByTestId('host-row')).toBeInTheDocument();
  });
});
