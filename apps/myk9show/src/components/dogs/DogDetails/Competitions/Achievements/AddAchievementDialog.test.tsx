import { describe, it, expect, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import AddAchievementDialog from './AddAchievementDialog';

vi.mock('@/components/common/DatePickerField', () => ({
  default: ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
    <input aria-label="Date" value={value} onChange={e => onChange(e.target.value)} />
  ),
}));

describe('AddAchievementDialog', () => {
  // Every field was bound to '', so nothing typed could stay and nothing saved.
  it('keeps what is typed and saves it', () => {
    const onAdd = vi.fn();
    render(<AddAchievementDialog open onClose={vi.fn()} onAdd={onAdd} />);
    fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: 'Novice Jumper' } });
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-03-14' } });
    fireEvent.change(screen.getByLabelText(/^Description/), { target: { value: 'Third leg' } });
    expect(screen.getByLabelText(/^Title/)).toHaveValue('Novice Jumper');

    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(onAdd).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Novice Jumper',
        date: '2026-03-14',
        description: 'Third leg',
      })
    );
  });
});
