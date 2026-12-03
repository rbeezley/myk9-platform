import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { HideResultsButton, hideBlockedReason } from './HideResultsButton';

describe('HideResultsButton', () => {
  it('blocks the confirm, with the reason, when something changes while the dialog is open', async () => {
    const onHide = vi.fn();
    const props = { className: 'Container Novice A', hiding: false, onHide };
    const { user, rerender } = render(<HideResultsButton {...props} blockedReason={null} />);

    await user.click(screen.getByRole('button', { name: 'Hide results' }));
    const dialog = await screen.findByRole('alertdialog');
    rerender(<HideResultsButton {...props} blockedReason="Needs a connection to hide results." />);

    const confirm = within(dialog).getByRole('button', { name: 'Hide results' });
    expect(confirm).toBeDisabled();
    expect(within(dialog).getByText('Needs a connection to hide results.')).toBeInTheDocument();
    await user.click(confirm);
    expect(onHide).not.toHaveBeenCalled();
  });
});

describe('hideBlockedReason (MYK9-1318)', () => {
  it('says nothing when online and idle', () => {
    expect(hideBlockedReason({ online: true, busy: false })).toBeNull();
  });

  it('says it needs a connection offline, even when busy', () => {
    expect(hideBlockedReason({ online: false, busy: false })).toBe(
      'Needs a connection to hide results.'
    );
    expect(hideBlockedReason({ online: false, busy: true })).toBe(
      'Needs a connection to hide results.'
    );
  });

  it('asks to wait for the current action when online and busy', () => {
    expect(hideBlockedReason({ online: true, busy: true })).toBe(
      'Wait for the current action to finish.'
    );
  });
});

describe('HideResultsButton confirm', () => {
  const props = { className: 'Container Novice A', hiding: false, blockedReason: null };

  it('asks first and hides only on the confirm', async () => {
    const onHide = vi.fn();
    const { user } = render(<HideResultsButton {...props} onHide={onHide} />);

    await user.click(screen.getByRole('button', { name: 'Hide results' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('Hide results for Container Novice A?')).toBeInTheDocument();
    expect(onHide).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole('button', { name: 'Hide results' }));
    expect(onHide).toHaveBeenCalledTimes(1);
  });

  it('cancelling the confirm does not hide', async () => {
    const onHide = vi.fn();
    const { user } = render(<HideResultsButton {...props} onHide={onHide} />);

    await user.click(screen.getByRole('button', { name: 'Hide results' }));
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(onHide).not.toHaveBeenCalled();
  });

  it('is disabled, with the reason, when blocked or already hiding', () => {
    const { rerender } = render(
      <HideResultsButton
        {...props}
        blockedReason="Needs a connection to hide results."
        onHide={vi.fn()}
      />
    );
    expect(screen.getByRole('button', { name: 'Hide results' })).toBeDisabled();
    expect(screen.getByText('Needs a connection to hide results.')).toBeInTheDocument();

    rerender(<HideResultsButton {...props} hiding onHide={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Hide results' })).toBeDisabled();
  });
});
