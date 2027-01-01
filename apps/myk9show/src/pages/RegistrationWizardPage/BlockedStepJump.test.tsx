import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';
import { Checkbox } from '@/components/ui/checkbox';
import { ENTRY_AGREEMENT_ROW_ID } from '@/components/shows/RegistrationWorkflow/PaymentStep/types';
import { BlockedStepJump } from './BlockedStepJump';
import { AGREEMENT_UNTICKED_REASON, SIGNED_FORM_UNTICKED_REASON } from './proceedGating';

describe('BlockedStepJump (MYK9-3887)', () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
  });

  it.each([AGREEMENT_UNTICKED_REASON, SIGNED_FORM_UNTICKED_REASON])(
    'scrolls to and focuses the agreement box, without ticking it: %s',
    async reason => {
      const onChange = vi.fn();
      render(
        <>
          <div id={ENTRY_AGREEMENT_ROW_ID}>
            <Checkbox aria-label="I agree" checked={false} onCheckedChange={onChange} />
          </div>
          <BlockedStepJump handlerClash={false} reason={reason} />
        </>
      );
      await userEvent.click(screen.getByRole('button', { name: 'Go to the agreement' }));
      await waitFor(() => expect(screen.getByRole('checkbox', { name: 'I agree' })).toHaveFocus());
      expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({
        behavior: 'smooth',
        block: 'center',
      });
      expect(onChange).not.toHaveBeenCalled();
    }
  );

  it('offers no jump when something else blocks, or nothing does', () => {
    const { rerender } = render(
      <BlockedStepJump handlerClash={false} reason="Choose a payment method to continue." />
    );
    expect(screen.queryByRole('button')).toBeNull();
    rerender(<BlockedStepJump handlerClash={false} reason={null} />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('still offers the handler question jump', () => {
    render(<BlockedStepJump handlerClash reason="Who handles Acorn? Answer it below." />);
    expect(screen.getByRole('button', { name: 'Go to the question' })).toBeInTheDocument();
  });
});
