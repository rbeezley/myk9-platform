import { describe, it, expect, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import AddExternalShowDialog from './AddExternalShowDialog';

describe('AddExternalShowDialog', () => {
  // Every field was bound to '', so no external show could be entered.
  it('keeps what is typed and saves it', () => {
    const onSave = vi.fn();
    render(<AddExternalShowDialog show={null} mode="add" open onClose={vi.fn()} onSave={onSave} />);
    fireEvent.change(screen.getByLabelText(/^Competition Name/), {
      target: { value: 'County Fair Trial' },
    });
    fireEvent.change(screen.getByLabelText(/^Date/), { target: { value: '2027-02-06' } });
    fireEvent.change(screen.getByLabelText(/^Location/), { target: { value: 'Topeka' } });
    expect(screen.getByLabelText(/^Competition Name/)).toHaveValue('County Fair Trial');
    expect(screen.queryByLabelText('Dog ID')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'County Fair Trial',
        date: '2027-02-06',
        location: 'Topeka',
        status: 'Upcoming',
      })
    );
  });
});
