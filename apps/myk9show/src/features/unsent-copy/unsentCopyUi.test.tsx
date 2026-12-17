import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SaveUnsentCopyButton } from './SaveUnsentCopyButton';
import { UnsentCopyPanel } from './UnsentCopyPanel';

const { sync, save, load } = vi.hoisted(() => ({
  sync: { canUse: true, total: 0, online: true, refusedCount: 0 },
  save: vi.fn(async () => {}),
  load: vi.fn(async (_file: File) => {}),
}));
vi.mock('@/hooks/useUnsentWork', () => ({ useUnsentWork: () => sync }));
vi.mock('@/lib/networkUtils', () => ({ useOnlineStatus: () => sync.online }));
vi.mock('./useUnsentCopy', () => ({
  useUnsentCopy: () => ({
    save,
    load,
    busy: false,
    message: null,
    canUse: sync.canUse,
    accountId: 'me',
  }),
  useOwnUnsentCount: () => sync.total,
}));

beforeEach(() => {
  sync.total = 0;
  sync.online = true;
  sync.canUse = true;
  sync.refusedCount = 0;
  vi.clearAllMocks();
});

describe('SaveUnsentCopyButton', () => {
  it('shows nothing to a secretary who is online with nothing refused', () => {
    sync.total = 3;
    render(<SaveUnsentCopyButton />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('shows nothing when no changes are waiting, even offline', () => {
    sync.online = false;
    render(<SaveUnsentCopyButton />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('offers the copy offline while changes wait, and saves on a tap', async () => {
    sync.total = 3;
    sync.online = false;
    render(<SaveUnsentCopyButton />);
    await userEvent.click(screen.getByRole('button', { name: 'Save a copy of unsent work' }));
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('offers the copy online when a change was refused', () => {
    sync.total = 1;
    sync.refusedCount = 1;
    render(<SaveUnsentCopyButton />);
    expect(screen.getByRole('button', { name: 'Save a copy of unsent work' })).toBeTruthy();
  });
});

describe('a passcode session', () => {
  it('is offered neither Save nor Load', () => {
    sync.canUse = false;
    sync.total = 2;
    sync.online = false;
    render(
      <>
        <SaveUnsentCopyButton />
        <UnsentCopyPanel />
      </>
    );
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('UnsentCopyPanel', () => {
  it('hides Save when nothing is waiting, and still lets a saved copy be loaded', async () => {
    render(<UnsentCopyPanel />);
    expect(screen.queryByRole('button', { name: 'Save a copy' })).toBeNull();
    const file = new File(['{}'], 'copy.json', { type: 'application/json' });
    await userEvent.upload(screen.getByLabelText('Saved copy file'), file);
    await waitFor(() => expect(load).toHaveBeenCalledWith(file));
  });

  it('offers Save when changes are waiting', async () => {
    sync.total = 2;
    render(<UnsentCopyPanel />);
    expect(screen.getByText(/2 changes have not been sent yet/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Save a copy' }));
    expect(save).toHaveBeenCalledTimes(1);
  });
});
