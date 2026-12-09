import { act, fireEvent, screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { DockedPanel, DOCKED_PANEL_ROOT_CLASS } from './DockedPanel';
import { lockBodyScroll, popOpenOverlay, pushOpenOverlay } from '@/lib/overlayStack';

function Page({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <div>
      <button type="button">Page button</button>
      <DockedPanel open={open} onClose={onClose} title="Ask for help" footer={<p>Footer</p>}>
        <p>Step 1</p>
      </DockedPanel>
    </div>
  );
}

describe('DockedPanel', () => {
  it('renders nothing and leaves the page alone while closed', () => {
    render(<Page open={false} onClose={vi.fn()} />);
    expect(screen.queryByTestId('docked-panel')).not.toBeInTheDocument();
    expect(document.documentElement).not.toHaveClass(DOCKED_PANEL_ROOT_CLASS);
  });

  it('gives the page room while open and takes it back on close', () => {
    const { rerender } = render(<Page open onClose={vi.fn()} />);
    expect(screen.getByRole('complementary', { name: 'Ask for help' })).toBeInTheDocument();
    expect(screen.getByText('Step 1')).toBeInTheDocument();
    expect(screen.getByText('Footer')).toBeInTheDocument();
    expect(document.documentElement).toHaveClass(DOCKED_PANEL_ROOT_CLASS);

    rerender(<Page open={false} onClose={vi.fn()} />);
    expect(document.documentElement).not.toHaveClass(DOCKED_PANEL_ROOT_CLASS);
  });

  it('stays open when the user works in the page', async () => {
    const onClose = vi.fn();
    const { user } = render(<Page open onClose={onClose} />);
    await user.click(screen.getByRole('button', { name: 'Page button' }));
    fireEvent.mouseDown(document.body);
    fireEvent.click(document.body);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText('Step 1')).toBeInTheDocument();
  });

  it('closes from its X button and from Escape', async () => {
    const onClose = vi.fn();
    const { user } = render(<Page open onClose={onClose} />);
    await user.click(screen.getByRole('button', { name: 'Close panel' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('leaves Escape to a dialog opened over the page', () => {
    const onClose = vi.fn();
    render(<Page open onClose={onClose} />);
    const dialogId = Symbol('dialog');
    act(() => {
      pushOpenOverlay(dialogId);
      lockBodyScroll();
    });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    act(() => popOpenOverlay(dialogId));
  });
});
