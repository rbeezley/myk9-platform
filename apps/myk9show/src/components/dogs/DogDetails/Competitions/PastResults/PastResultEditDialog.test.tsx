/**
 * MYK9-3573: the dialog offered an editable Class that Save never sent, so a
 * correction looked saved and was thrown away. The class is shown, not offered.
 */
import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';
import type { PastResult } from '@/types/results-types';
import PastResultEditDialog from './PastResultEditDialog';

const result: PastResult = {
  id: 'manual-1',
  showName: 'Valley Trial',
  date: '2026-05-02',
  judge: 'Pat Lee',
  className: 'Interior Novice (A)',
  placement: '2',
  source: 'external',
};

describe('PastResultEditDialog', () => {
  it('shows the class and how to change it, without offering a field for it', () => {
    render(<PastResultEditDialog open onClose={vi.fn()} onSave={vi.fn()} initialResult={result} />);

    expect(screen.getByText('Interior Novice (A)')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: /class/i })).not.toBeInTheDocument();
    expect(
      screen.getByText('To change the class, delete this result and log it again.')
    ).toBeInTheDocument();
  });

  it('still saves a result that has no element, so its other details can be fixed', async () => {
    const onSave = vi.fn();
    render(
      <PastResultEditDialog
        open
        onClose={vi.fn()}
        onSave={onSave}
        initialResult={{ ...result, className: ' Novice' }}
      />
    );

    await userEvent.click(screen.getByRole('button', { name: /save/i }));

    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ showName: 'Valley Trial' }));
  });
});
