import { describe, expect, it } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { TOAST_BUTTON_CLASSES } from '@/components/layout/toasterButtonClasses';
import { ToastButton } from './ToastButton';

// MYK9-2359: docs/INTENT.md sets 44px as the floor for a destructive action. Sonner sizes only
// the buttons it renders itself, so a button we supply must wear the same classes AppToaster gives.
describe('ToastButton', () => {
  it.each([
    ['action', 'Try again'],
    ['cancel', 'Discard'],
  ] as const)('the %s button wears the toaster touch-target classes', (kind, label) => {
    render(
      <ToastButton kind={kind} onClick={() => undefined}>
        {label}
      </ToastButton>
    );
    const button = screen.getByRole('button', { name: label });
    for (const className of TOAST_BUTTON_CLASSES.split(' ')) {
      expect(button).toHaveClass(className);
    }
    expect(TOAST_BUTTON_CLASSES).toContain('!min-h-11');
  });
});
