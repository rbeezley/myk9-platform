import { beforeEach, describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen, waitFor } from '@/test/utils/testUtils';
import { Checkbox } from '@/components/ui/checkbox';
import { BlockedStepJump } from '@/pages/RegistrationWizardPage/BlockedStepJump';
import { AGREEMENT_UNTICKED_REASON } from '@/pages/RegistrationWizardPage/proceedGating';
import { ENTRY_AGREEMENT_ROW_ID } from '../PaymentStep/types';
import { EntriesPanel } from './EntriesPanel';

describe('EntriesPanel and the agreement jump (MYK9-3887)', () => {
  const drawer = () => screen.queryByTestId('entries-panel-details-list');
  const drawerOpenAtScroll: boolean[] = [];

  beforeEach(() => {
    drawerOpenAtScroll.length = 0;
    Element.prototype.scrollIntoView = vi.fn(() => {
      drawerOpenAtScroll.push(!!drawer());
    });
  });

  it('closes the open list before scrolling, so it cannot cover the box', async () => {
    render(
      <>
        <div id={ENTRY_AGREEMENT_ROW_ID}>
          <Checkbox aria-label="I agree" />
        </div>
        <EntriesPanel
          groups={[]}
          navigation={<BlockedStepJump handlerClash={false} reason={AGREEMENT_UNTICKED_REASON} />}
        />
      </>
    );
    await userEvent.click(screen.getByTestId('entries-panel-details'));
    expect(drawer()).not.toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Go to the agreement' }));

    await waitFor(() => expect(drawerOpenAtScroll).toEqual([false]));
    expect(drawer()).toBeNull();
    expect(screen.getByRole('checkbox', { name: 'I agree' })).toHaveFocus();
  });
});
