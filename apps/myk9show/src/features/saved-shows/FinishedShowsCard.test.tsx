import { beforeEach, describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen } from '@/test/utils/testUtils';
import { FinishedShowsCard } from './FinishedShowsCard';
import { listFinishedShowsOnDevice, removeShowFromDevice } from './finishedShowStorage';

vi.mock('./finishedShowStorage', () => ({
  listFinishedShowsOnDevice: vi.fn(),
  removeShowFromDevice: vi.fn(),
}));

const show = (id: string, hasUnsentChanges: boolean) => ({
  id,
  name: `Trial ${id}`,
  startDate: '2026-11-14',
  endDate: '2026-11-15',
  hasUnsentChanges,
});

describe('FinishedShowsCard', () => {
  beforeEach(() => {
    vi.mocked(removeShowFromDevice).mockReset().mockResolvedValue('removed');
    vi.mocked(listFinishedShowsOnDevice).mockReset();
  });

  it('removes a show only after the confirmation', async () => {
    vi.mocked(listFinishedShowsOnDevice)
      .mockResolvedValueOnce([show('one', false)])
      .mockResolvedValue([]);
    const user = userEvent.setup();
    render(<FinishedShowsCard />);

    await user.click(
      await screen.findByRole('button', { name: 'Remove Trial one from this device' })
    );
    expect(removeShowFromDevice).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Remove from this device' }));

    expect(await screen.findByText('No finished shows are saved on this device.')).toBeVisible();
    expect(removeShowFromDevice).toHaveBeenCalledWith('one');
  });

  it('does not offer to remove a show with unsent changes', async () => {
    vi.mocked(listFinishedShowsOnDevice).mockResolvedValue([show('two', true)]);
    render(<FinishedShowsCard />);

    expect(
      await screen.findByRole('button', { name: 'Remove Trial two from this device' })
    ).toBeDisabled();
    expect(screen.getByText(/Has changes that are not sent yet/)).toBeVisible();
  });
});
