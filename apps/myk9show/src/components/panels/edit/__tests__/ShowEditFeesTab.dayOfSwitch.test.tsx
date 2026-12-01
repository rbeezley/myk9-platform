import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { render } from '@/test/utils/testUtils';

vi.mock('@/components/ui/tabs', () => import('../../../common/__tests__/mockTabs'));

vi.mock('@/components/classes/useShowClassOwnFees', () => ({
  useShowClassOwnFees: () => undefined,
}));

import { ShowEditFeesTab } from '../ShowEditFeesTab';
import type { FormValidation } from '@/hooks/useFormValidation';
import type { ShowEditFormData } from '../ShowEditPanel.types';

const data: ShowEditFormData = {
  id: 'show-1',
  name: 'Test Show',
  status: 'draft',
  organization: 'AKC',
  clubId: 'c1',
  startDate: '2026-05-01',
  endDate: '2026-05-02',
  location: 'Dogtown',
  entryOpenDate: '2026-04-01',
  entryCloseDate: '2026-04-15',
  preEntryFee: '25',
  dayOfShowFee: '30',
  assignedJudges: [],
  acceptCheckPayments: false,
  acceptCashPayments: false,
  style: 'monogram',
};

// MYK9-2644
describe('"We take day-of-show entries" switch on the Fees tab', () => {
  it('is on by default and shows the Day-of-Show Fee', () => {
    render(<ShowEditFeesTab data={data} handleCheckboxChange={vi.fn(() => vi.fn())} />);

    expect(screen.getByRole('switch', { name: 'We take day-of-show entries' })).toBeChecked();
    expect(screen.getByLabelText('Day-of-Show Fee')).toBeInTheDocument();
  });

  it('hides the Day-of-Show Fee and says pre-entry only when off', () => {
    render(
      <ShowEditFeesTab
        data={{ ...data, acceptsDayOfEntries: false }}
        handleCheckboxChange={vi.fn(() => vi.fn())}
      />
    );

    expect(screen.getByRole('switch', { name: 'We take day-of-show entries' })).not.toBeChecked();
    expect(screen.queryByLabelText('Day-of-Show Fee')).not.toBeInTheDocument();
    expect(screen.getByText('Pre-entry only. No day-of-show entries.')).toBeInTheDocument();
  });

  it('turns the setting off through the form', () => {
    const setField = vi.fn();
    const handleCheckboxChange = vi.fn(() => setField);
    render(<ShowEditFeesTab data={data} handleCheckboxChange={handleCheckboxChange} />);

    fireEvent.click(screen.getByRole('switch', { name: 'We take day-of-show entries' }));

    expect(handleCheckboxChange).toHaveBeenCalledWith('acceptsDayOfEntries');
    expect(setField.mock.calls[0]?.[0]).toBe(false);
  });

  it('clears the Day-of-Show Fee when the switch is turned off', () => {
    const setValue = vi.fn();
    const form = {
      setValue,
      touchField: vi.fn(),
      getError: () => undefined,
      getFieldProps: () => ({}),
    } as unknown as FormValidation<ShowEditFormData>;
    render(<ShowEditFeesTab data={data} form={form} handleCheckboxChange={vi.fn(() => vi.fn())} />);

    fireEvent.click(screen.getByRole('switch', { name: 'We take day-of-show entries' }));

    expect(setValue).toHaveBeenCalledWith('dayOfShowFee', '');
  });
});
