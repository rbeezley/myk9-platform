import { fireEvent, render, screen } from '@/test/utils/testUtils';
import { createPortal } from 'react-dom';
import { describe, expect, it } from 'vitest';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './dialog';

// MYK9-3117: Tab past the last control (and Shift+Tab before the first) wraps inside the dialog
// instead of passing through Base UI's focus guard to <body>.
describe('Dialog Tab wrapping', () => {
  const renderDialog = () =>
    render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Set status</DialogTitle>
          <DialogDescription>Pick one</DialogDescription>
          <button type="button">Checked-in</button>
          <button type="button">Pulled</button>
        </DialogContent>
      </Dialog>
    );

  it('wraps from the built-in Close to the first control', async () => {
    const { user } = renderDialog();
    const first = await screen.findByRole('button', { name: 'Checked-in' });

    screen.getByRole('button', { name: 'Close' }).focus();
    await user.tab();

    expect(first).toHaveFocus();
  });

  it('wraps Shift+Tab from the first control back to Close', async () => {
    const { user } = renderDialog();
    const first = await screen.findByRole('button', { name: 'Checked-in' });

    first.focus();
    await user.tab({ shift: true });

    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();
  });

  it('leaves Tab from any other control to the browser', async () => {
    renderDialog();
    const pulled = await screen.findByRole('button', { name: 'Pulled' });

    const notPrevented = fireEvent.keyDown(pulled, { key: 'Tab' });

    expect(notPrevented).toBe(true);
  });

  it('skips a hidden control when wrapping', async () => {
    const { user } = render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Shortcuts</DialogTitle>
          <DialogDescription>Pick one</DialogDescription>
          <div hidden>
            <button type="button">Hidden</button>
          </div>
          <button type="button">Visible</button>
        </DialogContent>
      </Dialog>
    );

    screen.getByRole('button', { name: 'Close' }).focus();
    await user.tab();

    expect(screen.getByRole('button', { name: 'Visible' })).toHaveFocus();
  });

  it('keeps focus on Close in a dialog with no other control, both directions', async () => {
    const { user } = render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Report</DialogTitle>
          <DialogDescription>Read only</DialogDescription>
        </DialogContent>
      </Dialog>
    );
    const close = await screen.findByRole('button', { name: 'Close' });

    close.focus();
    await user.tab();
    expect(close).toHaveFocus();
    await user.tab({ shift: true });
    expect(close).toHaveFocus();
  });

  it('ignores a Tab raised by a portaled Close outside this dialog', async () => {
    render(
      <Dialog open>
        <DialogContent showCloseButton={false}>
          <DialogTitle>Outer</DialogTitle>
          <DialogDescription>Outer</DialogDescription>
          <button type="button">Outer control</button>
          <button type="button" data-dialog-built-in-close="">
            Own close
          </button>
          {createPortal(
            <button type="button" data-dialog-built-in-close="">
              Portaled close
            </button>,
            document.body
          )}
        </DialogContent>
      </Dialog>
    );
    const portaled = await screen.findByText('Portaled close');

    // React bubbles the event through the portal into the outer dialog; its guard must skip it.
    const notPrevented = fireEvent.keyDown(portaled, { key: 'Tab' });

    expect(notPrevented).toBe(true);
    expect(screen.getByRole('button', { name: 'Outer control' })).not.toHaveFocus();
  });

  it('wraps to the checked radio, not an unchecked one the browser skips', async () => {
    const { user } = render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Delete user</DialogTitle>
          <DialogDescription>Choose</DialogDescription>
          <input type="radio" name="mode" aria-label="Deactivate" defaultChecked={false} />
          <input type="radio" name="mode" aria-label="Permanently delete" defaultChecked />
        </DialogContent>
      </Dialog>
    );
    const checked = await screen.findByRole('radio', { name: 'Permanently delete' });

    screen.getByRole('button', { name: 'Close' }).focus();
    await user.tab();
    expect(checked).toHaveFocus();

    await user.tab({ shift: true });
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();
  });
});
