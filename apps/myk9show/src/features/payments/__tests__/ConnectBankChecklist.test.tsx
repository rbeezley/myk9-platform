import { describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen } from '@/test/utils/testUtils';
import { ConnectBankChecklist } from '../ConnectBankChecklist';

describe('ConnectBankChecklist actions (MYK9-3319)', () => {
  it('Not now returns without continuing to Stripe, before and after answering', async () => {
    const user = userEvent.setup();
    const onContinue = vi.fn();
    const onCancel = vi.fn();
    render(<ConnectBankChecklist isStarting={false} onContinue={onContinue} onCancel={onCancel} />);

    await user.click(screen.getByRole('button', { name: 'Not now' }));
    await user.click(screen.getByRole('radio', { name: /No, the club doesn/ }));
    await user.click(screen.getByRole('button', { name: 'Not now' }));

    expect(onCancel).toHaveBeenCalledTimes(2);
    expect(onContinue).not.toHaveBeenCalled();
  });

  it('keeps Continue to Stripe before Not now in tab order and passes the EIN answer', async () => {
    const user = userEvent.setup();
    const onContinue = vi.fn();
    render(<ConnectBankChecklist isStarting={false} onContinue={onContinue} onCancel={vi.fn()} />);

    await user.click(screen.getByRole('radio', { name: /Yes, the club has an EIN/ }));
    const next = screen.getByRole('button', { name: 'Continue to Stripe' });
    next.focus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Not now' })).toHaveFocus();

    await user.click(next);
    expect(onContinue).toHaveBeenCalledWith(true);
  });
});
