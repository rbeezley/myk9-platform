import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';
import { ExportColumnsDialog } from './ExportColumnsDialog';

const columns = ['Dog', 'Owner', 'Entry Fee'];

function setup(onConfirm = vi.fn()) {
  render(
    <ExportColumnsDialog
      open
      onOpenChange={() => {}}
      exportId="t"
      title="Export test"
      columns={columns}
      onConfirm={onConfirm}
    />
  );
  return onConfirm;
}

describe('ExportColumnsDialog', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('downloads every column by default', async () => {
    const onConfirm = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Download CSV' }));
    expect(onConfirm).toHaveBeenCalledWith(columns);
  });

  it('sends only the unticked-away selection and remembers it', async () => {
    const onConfirm = setup();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Owner' }));
    await userEvent.click(screen.getByRole('button', { name: 'Download CSV' }));
    expect(onConfirm).toHaveBeenCalledWith(['Dog', 'Entry Fee']);
    expect(window.localStorage.getItem('myk9:export-columns:t')).toBe('["Dog","Entry Fee"]');
  });

  it('pre-selects the remembered choice', () => {
    window.localStorage.setItem('myk9:export-columns:t', '["Owner"]');
    setup();
    expect(screen.getByRole('checkbox', { name: 'Owner' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Dog' })).not.toBeChecked();
  });

  it('blocks download with no columns', async () => {
    setup();
    await userEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.getByRole('button', { name: 'Download CSV' })).toBeDisabled();
  });
});
