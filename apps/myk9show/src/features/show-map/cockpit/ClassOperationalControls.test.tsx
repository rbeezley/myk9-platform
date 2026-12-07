import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { render } from '@/test/utils/testUtils';

import { ClassStatusBadge, ExpectedStartControl } from './ClassOperationalControls';

describe('ClassStatusBadge', () => {
  it('reads as a plain status badge with no menu or button', () => {
    render(<ClassStatusBadge lifecycle="in-progress" />);

    expect(screen.getByText('In progress')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('menuitem')).toBeNull();
  });

  it('says so when the status is unknown', () => {
    render(<ClassStatusBadge lifecycle={null} />);

    expect(screen.getByText('Status unknown')).toBeInTheDocument();
  });
});

describe('ExpectedStartControl', () => {
  const editing = {
    effective: '10:30',
    canRevert: true,
    canManageShow: true,
    editing: true,
    onEditingChange: vi.fn(),
    onSet: vi.fn(),
    onRevert: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('hands the revert to the draft and closes the editor, writing nothing itself', async () => {
    const { user } = render(<ExpectedStartControl {...editing} />);

    await user.click(screen.getByRole('button', { name: 'Use scheduled time' }));

    expect(editing.onRevert).toHaveBeenCalledTimes(1);
    expect(editing.onEditingChange).toHaveBeenCalledWith(false);
  });

  it('offers no way back to the scheduled time while none is revised', () => {
    render(<ExpectedStartControl {...editing} canRevert={false} />);

    expect(screen.queryByRole('button', { name: 'Use scheduled time' })).toBeNull();
  });

  it('hands the time to the draft with the check mark', async () => {
    const { user } = render(<ExpectedStartControl {...editing} />);

    await user.click(screen.getByRole('button', { name: 'Use this expected start' }));

    expect(editing.onSet).toHaveBeenCalledWith('10:30');
    expect(editing.onEditingChange).toHaveBeenCalledWith(false);
  });
});

describe('ExpectedStartControl read-only', () => {
  const base = {
    effective: '',
    canRevert: false,
    canManageShow: false,
    onSet: vi.fn(),
    onRevert: vi.fn(),
  };

  it('reads as the fact "Not set" with no button when no time is set', () => {
    render(<ExpectedStartControl {...base} />);

    expect(screen.getByText('Not set')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByText('Set expected start')).toBeNull();
  });

  it('still shows a set time', () => {
    render(<ExpectedStartControl {...base} effective="10:00" />);

    expect(screen.getByText(/^10:00/)).toBeInTheDocument();
    expect(screen.queryByText('Not set')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
