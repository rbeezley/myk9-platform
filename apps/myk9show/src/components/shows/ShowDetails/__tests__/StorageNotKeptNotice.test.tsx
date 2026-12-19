import { act, render, screen } from '@/test/utils/testUtils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StorageNotKeptNotice } from '../StorageNotKeptNotice';

const storage = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('@/lib/persistentStorage', () => ({ requestPersistentStorage: storage.request }));

function renderNotice(endDate: string | undefined) {
  return render(<StorageNotKeptNotice endDate={endDate} />);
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
  });

  it('warns before the show when the browser refused to keep storage', async () => {
    storage.request.mockResolvedValue('not-persisted');
    renderNotice('2999-01-01');
    expect(await screen.findByText(/may clear the show data saved on this laptop/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Installing the app' }).getAttribute('href')).toBe(
      '/account?section=install'
    );
    expect(
      screen.getByRole('link', { name: 'save a copy of unsent work' }).getAttribute('href')
    ).toBe('/account?section=data');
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
    expect(await screen.findByText(/may clear the show data/)).toBeTruthy();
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
