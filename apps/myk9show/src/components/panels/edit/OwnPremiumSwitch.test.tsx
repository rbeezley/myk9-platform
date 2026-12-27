import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, userEvent, waitFor } from '@/test/utils/testUtils';
import { useShowStore } from '@/store/showStore';
import { OwnPremiumSwitch } from './OwnPremiumSwitch';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const updateShow = vi.fn(async () => undefined);

function seedShow(flags: Record<string, boolean> = {}) {
  useShowStore.setState({ shows: [{ id: 'show-1', ...flags }], updateShow } as never);
}

describe('OwnPremiumSwitch (MYK9-3661)', () => {
  beforeEach(() => {
    updateShow.mockClear();
  });

  it.each([
    [{}, true],
    [{ publishesOwnPremium: true }, false],
  ])('shows %o and saves %s on a flip', async (seed, next) => {
    seedShow(seed);
    render(<OwnPremiumSwitch showId="show-1" />);

    await userEvent.click(screen.getByRole('switch', { name: 'We publish our own premium list' }));

    await waitFor(() =>
      expect(updateShow).toHaveBeenCalledWith('show-1', { publishesOwnPremium: next })
    );
  });
});
