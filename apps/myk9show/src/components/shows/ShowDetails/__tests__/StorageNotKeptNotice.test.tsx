import { act, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StorageNotKeptNotice } from '../StorageNotKeptNotice';

const storage = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('@/lib/persistentStorage', () => ({ requestPersistentStorage: storage.request }));

function renderNotice(endDate: string | undefined) {
  return render(
    <MemoryRouter>
      <StorageNotKeptNotice endDate={endDate} />
    </MemoryRouter>
  );
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('StorageNotKeptNotice', () => {
  afterEach(() => {
    vi.useRealTimers();
    storage.request.mockReset();
  });

  it('warns before the show when the browser refused to keep storage', async () => {
    storage.request.mockResolvedValue('not-persisted');
    renderNotice('2999-01-01');
    expect(await screen.findByText(/may clear the show data saved on this laptop/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'install the app' }).getAttribute('href')).toBe(
      '/account?section=install'
    );
    expect(
      screen.getByRole('link', { name: 'save a copy of unsent work' }).getAttribute('href')
    ).toBe('/account?section=data');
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
