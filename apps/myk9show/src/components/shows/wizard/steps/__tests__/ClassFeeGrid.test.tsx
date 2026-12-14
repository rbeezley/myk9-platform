/**
 * MYK9-3044: the setup fee grid writes one fee per class to every trial's copy of that class,
 * previews "Set every class to" before it applies, undoes it, and refuses $0 beside the field.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { useWizardStore } from '@/store/wizardStore';
import { ClassFeeGrid } from '../ClassFeeGrid';

const cls = (className: string, entryFee?: number) => ({
  templateId: 'tpl',
  customizations: {
    className,
    element: className,
    level: 'Novice',
    section: '',
    ...(entryFee === undefined ? {} : { entryFee }),
  },
});

const feesOf = (trialIndex: number) =>
  useWizardStore.getState().trials[trialIndex]!.classes.map(c => c.customizations.entryFee);

beforeEach(() => {
  useWizardStore.setState(state => ({
    show: { ...state.show, preEntryFee: 25, juniorHandlerFee: undefined },
    trials: [
      {
        id: 't1',
        trialDate: '2026-02-20',
        eventNumber: '1',
        classes: [cls('Container', 15), cls('Interior')],
      },
      { id: 't2', trialDate: '2026-02-21', eventNumber: '2', classes: [cls('Interior')] },
    ],
  }));
});

describe('ClassFeeGrid', () => {
  it('shows a blank fee as the show fee', () => {
    render(<ClassFeeGrid />);
    expect(screen.getByLabelText('Interior')).toHaveAttribute('placeholder', 'Show fee ($25.00)');
    expect(screen.getByLabelText('Container')).toHaveValue('15.00');
  });

  it('writes a class fee to every trial that offers the class', () => {
    render(<ClassFeeGrid />);
    const interior = screen.getByLabelText('Interior');
    fireEvent.focus(interior);
    fireEvent.change(interior, { target: { value: '20' } });
    fireEvent.blur(interior);
    expect(feesOf(0)).toEqual([15, 20]);
    expect(feesOf(1)).toEqual([20]);
  });

  it('refuses $0 beside the field, writes nothing and shows the fee it kept', () => {
    render(<ClassFeeGrid />);
    const container = screen.getByLabelText('Container');
    fireEvent.focus(container);
    fireEvent.change(container, { target: { value: '0' } });
    fireEvent.blur(container);
    expect(
      screen.getByText("A class can't be free. Leave it blank to charge the show fee. Kept $15.00.")
    ).toBeInTheDocument();
    expect(container).toHaveAttribute('aria-invalid', 'true');
    // The box never holds text the draft does not: moving on cannot lose or save it.
    expect(container).toHaveValue('15.00');
    expect(feesOf(0)).toEqual([15, undefined]);
  });

  it('cannot type a minus sign or letters', () => {
    render(<ClassFeeGrid />);
    const interior = screen.getByLabelText('Interior');
    fireEvent.focus(interior);
    for (const typed of ['-5', 'abc', '2 0']) {
      fireEvent.change(interior, { target: { value: typed } });
      expect(interior).toHaveValue('');
    }
  });

  it('refuses a decimal comma typed key by key instead of reading 20,5 as $205', async () => {
    const view = render(<ClassFeeGrid />);
    const interior = screen.getByLabelText('Interior');
    await view.user.click(interior);
    await view.user.keyboard('20,5');
    expect(interior).toHaveValue('20,5');
    await view.user.tab();
    expect(
      screen.getByText('Use a period for cents, like 20.50. Kept the show fee.')
    ).toBeInTheDocument();
    expect(interior).toHaveValue('');
    expect(feesOf(0)).toEqual([15, undefined]);
    expect(feesOf(1)).toEqual([undefined]);
  });

  it('shows a class fee below the junior handler fee beside the box', () => {
    useWizardStore.setState(state => ({
      show: { ...state.show, organization: 'AKC', juniorHandlerFee: 20 },
    }));
    render(<ClassFeeGrid />);
    expect(
      screen.getByText("A class fee can't be less than the junior handler fee ($20.00).")
    ).toBeInTheDocument();
  });

  it('previews "Set every class to", applies it, and Undo puts the fees back', () => {
    render(<ClassFeeGrid />);
    fireEvent.change(screen.getByLabelText('Set every class to'), { target: { value: '30' } });
    expect(screen.getByText('Set would change 2 of 2 fees.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Set' }));
    expect(feesOf(0)).toEqual([30, 30]);
    expect(feesOf(1)).toEqual([30]);

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(feesOf(0)).toEqual([15, undefined]);
    expect(feesOf(1)).toEqual([undefined]);
  });
});
