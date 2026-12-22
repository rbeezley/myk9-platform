import { act, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@/test/utils/testUtils';

const mocks = vi.hoisted(() => ({
  isOnline: true,
  first: vi.fn(),
  expedite: vi.fn(),
  status: {
    isSyncing: true,
    tablesStatus: {} as Record<string, string>,
    error: null as string | null,
  },
  triggerSync: vi.fn(),
}));

vi.mock('@/hooks/useAuthContext', () => ({ useAuthContext: () => ({ user: { id: 'u1' } }) }));
vi.mock('@/hooks/useNetworkStatus', () => ({
  useNetworkStatus: () => ({ isOnline: mocks.isOnline }),
}));
vi.mock('@/hooks/useReplicationSync', () => ({
  useReplicationSync: () => ({ status: mocks.status, triggerSync: mocks.triggerSync }),
}));
vi.mock('./firstDownload', async importOriginal => ({
  ...(await importOriginal<typeof import('./firstDownload')>()),
  isFirstDownload: mocks.first,
  expediteFirstDownload: mocks.expedite,
}));

import { FirstDownloadGate } from './FirstDownloadGate';
import './FirstDownloadScreen';
import { READY_HOLD_MS, SLOW_AFTER_MS } from './FirstDownloadScreen';
import { FIRST_DOWNLOAD_BATCHES } from './firstDownload';

const page = <p>the page</p>;
const gate = <FirstDownloadGate>{page}</FirstDownloadGate>;
const allSaved = Object.fromEntries(
  FIRST_DOWNLOAD_BATCHES.flatMap(batch => batch.tables.map(table => [table, 'success']))
);
// The screen is loaded on demand, so wait for its module too.
const flush = async () => {
  await act(() => vi.advanceTimersByTimeAsync(0));
  await act(() => vi.dynamicImportSettled());
};

describe('FirstDownloadGate (MYK9-3354)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.localStorage.clear();
    mocks.isOnline = true;
    mocks.status = { isSyncing: true, tablesStatus: {}, error: null };
    mocks.first.mockReset().mockResolvedValue(true);
    mocks.expedite.mockReset();
    mocks.triggerSync.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders a device with saved data immediately, without even checking', () => {
    window.localStorage.setItem('myk9:has-saved-data', '1');
    render(gate, { initialRoute: '/exhibitor/entries' });
    expect(screen.getByText('the page')).toBeInTheDocument();
    expect(mocks.first).not.toHaveBeenCalled();
  });

  it.each(['/sign-in', '/account', '/at-show?passcode=1'])('never covers %s', route => {
    render(gate, { initialRoute: route });
    expect(screen.getByText('the page')).toBeInTheDocument();
  });

  it('renders offline without covering', () => {
    mocks.isOnline = false;
    render(gate, { initialRoute: '/exhibitor/entries' });
    expect(screen.getByText('the page')).toBeInTheDocument();
  });

  it('opens a device that already holds data once the saved copy is read', async () => {
    mocks.first.mockResolvedValue(false);
    render(gate, { initialRoute: '/secretary' });
    await flush();
    expect(screen.getByText('the page')).toBeInTheDocument();
  });

  it('holds the page on a first download, then shows Ready and opens', async () => {
    const view = render(gate, { initialRoute: '/exhibitor/entries' });
    await flush();
    expect(screen.getByText('Getting your show ready')).toBeInTheDocument();
    expect(screen.queryByText('the page')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('0 of 3 done');

    mocks.status = { isSyncing: false, tablesStatus: allSaved, error: null };
    view.rerender(<FirstDownloadGate>{page}</FirstDownloadGate>);
    expect(
      screen.getByText('Open your show while you still have signal to save its entries too.')
    ).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(READY_HOLD_MS));
    expect(screen.getByText('the page')).toBeInTheDocument();
  });

  it('offers Open now when slow, and hurries the rest along', async () => {
    render(gate, { initialRoute: '/exhibitor/entries' });
    await flush();
    expect(screen.queryByRole('button', { name: 'Open now' })).not.toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(SLOW_AFTER_MS));

    act(() => screen.getByRole('button', { name: 'Open now' }).click());
    expect(mocks.expedite).toHaveBeenCalled();
    expect(screen.getByText('the page')).toBeInTheDocument();
  });

  it('says so when a download failed, and can try again', async () => {
    mocks.status = { isSyncing: false, tablesStatus: { shows: 'error' }, error: null };
    render(gate, { initialRoute: '/exhibitor/entries' });
    await flush();
    expect(screen.getByText('We could not get everything')).toBeInTheDocument();
    act(() => screen.getByRole('button', { name: 'Try again' }).click());
    expect(mocks.triggerSync).toHaveBeenCalled();
    expect(mocks.expedite).toHaveBeenCalled();
  });

  it('keeps a page opened offline when signal returns', async () => {
    mocks.isOnline = false;
    const view = render(gate, { initialRoute: '/at-show/s1' });
    mocks.isOnline = true;
    view.rerender(<FirstDownloadGate>{page}</FirstDownloadGate>);
    expect(screen.getByText('the page')).toBeInTheDocument();
    expect(mocks.first).not.toHaveBeenCalled();
  });

  it('offers Try again when the pass failed before any table', async () => {
    mocks.status = { isSyncing: false, tablesStatus: {}, error: 'no storage' };
    render(gate, { initialRoute: '/exhibitor/entries' });
    await flush();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('marks a failed step and never claims which step is running', async () => {
    mocks.status = { isSyncing: true, tablesStatus: { shows: 'error' }, error: null };
    render(gate, { initialRoute: '/exhibitor/entries' });
    await flush();
    const [first, second] = screen.getAllByRole('listitem');
    expect(first).toHaveTextContent('Not saved yet');
    expect(second).not.toHaveTextContent('Not saved yet');
    expect(screen.queryByText('Downloading now')).not.toBeInTheDocument();
  });
});
