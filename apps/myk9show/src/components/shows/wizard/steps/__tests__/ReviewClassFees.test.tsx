/** MYK9-3044: Review lists every class's fee and where it comes from before the show is saved. */
import { WIZARD_STEP } from '@/store/wizardSteps';
import { describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { ReviewClassFees } from '../ReviewClassFees';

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

const trial = (id: string, classes: ReturnType<typeof cls>[]) => ({
  id,
  trialDate: '2026-02-20',
  eventNumber: '1',
  classes,
});

describe('ReviewClassFees', () => {
  it('shows each effective fee with its source, grouping equal fees', () => {
    render(
      <ReviewClassFees
        trials={[
          trial('t1', [cls('Container', 15), cls('Interior', 20)]),
          trial('t2', [cls('Exterior', 20), cls('Buried')]),
        ]}
        showFee={25}
        onEdit={vi.fn()}
      />
    );
    const rows = screen.getAllByRole('row').slice(1);
    expect(
      rows.map(row =>
        within(row)
          .getAllByRole('cell')
          .map(c => c.textContent)
      )
    ).toEqual([
      ['Container', '$15.00', 'set here'],
      ['Interior, Exterior', '$20.00', 'set here'],
      ['Buried', '$25.00', 'show fee'],
    ]);
  });

  it('Edit Fees goes back to the Classes step', () => {
    const onEdit = vi.fn();
    render(
      <ReviewClassFees trials={[trial('t1', [cls('Buried')])]} showFee={25} onEdit={onEdit} />
    );
    screen.getByRole('button', { name: /Edit Fees/ }).click();
    expect(onEdit).toHaveBeenCalledWith(WIZARD_STEP.CLASSES);
  });
});
