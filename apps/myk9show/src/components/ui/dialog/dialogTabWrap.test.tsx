import { render, screen } from '@/test/utils/testUtils';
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

  it('wraps from Close to the first control and back', async () => {
    const { user } = renderDialog();
    const first = await screen.findByRole('button', { name: 'Checked-in' });
    const close = screen.getByRole('button', { name: 'Close' });

    close.focus();
    await user.tab();
    expect(first).toHaveFocus();

    await user.tab({ shift: true });
    expect(close).toHaveFocus();
  });
});
