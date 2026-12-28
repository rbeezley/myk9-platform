import { act, fireEvent, render, screen } from '@/test/utils/testUtils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StorageNotKeptNotice } from '../StorageNotKeptNotice';

const storage = vi.hoisted(() => ({ request: vi.fn(), own: { count: 3 } }));
vi.mock('@/lib/persistentStorage', () => ({ requestPersistentStorage: storage.request }));
vi.mock('@/hooks/useUnsentWork', () => ({ useUnsentWork: () => ({}) }));
vi.mock('@/features/unsent-copy/useUnsentCopy', () => ({
  useUnsentCopy: () => ({ accountId: 'acct-1' }),
  useOwnUnsentCount: () => storage.own.count,
}));

function renderNotice(endDate: string | undefined) {
  return render(<StorageNotKeptNotice endDate={endDate} showId="show-1" />);
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('StorageNotKeptNotice', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    storage.request.mockReset();
    storage.own.count = 3;
    sessionStorage.clear();
  });

  it('warns before the show when the browser refused to keep storage', async () => {
    storage.request.mockResolvedValue('not-persisted');
    renderNotice('2999-01-01');
    expect(await screen.findByText(/keep this show safe offline, install the app/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Installing the app' }).getAttribute('href')).toBe(
      '/account?section=install'
    );
    expect(
      screen.getByRole('link', { name: 'save a copy of unsent work' }).getAttribute('href')
    ).toBe('/account?section=data');
  });

  it('shows plain text, not a link, when nothing is waiting to be sent', async () => {
    storage.request.mockResolvedValue('not-persisted');
    storage.own.count = 0;
    renderNotice('2999-01-01');
    expect(await screen.findByText(/keep this show safe offline/)).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'save a copy of unsent work' })).toBeNull();
    expect(screen.getByText(/button will appear in the show header/)).toBeTruthy();
  });

  it('can be dismissed, and stays dismissed for that show this session', async () => {
    storage.request.mockResolvedValue('not-persisted');
    const first = renderNotice('2999-01-01');
    await screen.findByText(/keep this show safe offline/);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(first.container.textContent).toBe('');
    first.unmount();
    const second = renderNotice('2999-01-01');
    await flush();
    expect(second.container.textContent).toBe('');
    second.unmount();
    // A different show was not dismissed, so its notice still shows.
    render(<StorageNotKeptNotice endDate="2999-01-01" showId="show-2" />);
    expect(await screen.findByText(/keep this show safe offline/)).toBeTruthy();
  });

  it('leaves out the install advice when the app is already installed', async () => {
    storage.request.mockResolvedValue('not-persisted');
    vi.spyOn(window, 'matchMedia').mockImplementation(
      q =>
        ({
          matches: q.includes('standalone'),
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        }) as unknown as MediaQueryList
    );
    renderNotice('2999-01-01');
    expect(await screen.findByText(/keep this show safe offline/)).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Installing the app' })).toBeNull();
    expect(screen.getByRole('link', { name: 'save a copy of unsent work' })).toBeTruthy();
  });

  it('shows nothing when storage is kept', async () => {
    storage.request.mockResolvedValue('persisted');
    const { container } = renderNotice('2999-01-01');
    await flush();
    expect(container.textContent).toBe('');
  });

  it('shows nothing once the show has ended', async () => {
    storage.request.mockResolvedValue('not-persisted');
    const { container } = renderNotice('2000-01-01');
    await flush();
    expect(container.textContent).toBe('');
  });
});
