/**
 * MYK9-2709: the show-wide results privacy switch (MYK9-969) lives in Edit show > "This show
 * uses…" now that the Visibility settings sheet is gone. It only ever adds privacy.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, userEvent } from '@/test/utils/testUtils';
import { useShowStore } from '@/store/showStore';
import { ShowUsesSwitches } from './ShowUsesSwitches';

const hoisted = vi.hoisted(() => ({
  settings: {
    data: { selfCheckinEnabled: true, resultsPrivate: false } as
      { selfCheckinEnabled: boolean; resultsPrivate: boolean } | undefined,
  },
  privacyMutate: vi.fn(),
  online: { value: true },
}));

vi.mock('@/hooks/queries/useShowSettingsDatabase', () => ({
  useShowSettings: () => hoisted.settings,
}));
vi.mock('@/hooks/mutations/useShowSettingsMutations', () => ({
  useUpdateShowCheckin: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateShowResultsPrivacy: () => ({ mutate: hoisted.privacyMutate, isPending: false }),
}));
vi.mock('@/hooks/useNetworkStatus', () => ({ useIsOnline: () => hoisted.online.value }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const PRIVATE = "Keep this show's results private";

describe('ShowUsesSwitches results privacy (MYK9-969, MYK9-2709)', () => {
  beforeEach(() => {
    hoisted.privacyMutate.mockReset();
    hoisted.settings.data = { selfCheckinEnabled: true, resultsPrivate: false };
    hoisted.online.value = true;
    useShowStore.setState({ shows: [{ id: 'show-1' }], updateShow: vi.fn() } as never);
  });

  it('is off for a show that follows each exhibitor, and turning it on keeps the show private', async () => {
    render(<ShowUsesSwitches showId="show-1" />);
    const toggle = screen.getByRole('switch', { name: PRIVATE });
    expect(toggle).not.toBeChecked();
    await userEvent.click(toggle);
    expect(hoisted.privacyMutate).toHaveBeenCalledWith(
      { showId: 'show-1', resultsPrivate: true },
      expect.any(Object)
    );
  });

  it('says reports are unchanged when the show is private', () => {
    hoisted.settings.data = { selfCheckinEnabled: true, resultsPrivate: true };
    render(<ShowUsesSwitches showId="show-1" />);
    expect(screen.getByRole('switch', { name: PRIVATE })).toBeChecked();
    expect(screen.getByText(/Reports are unchanged/)).toBeInTheDocument();
  });

  it('cannot be flipped without a connection, or before the setting loads', async () => {
    hoisted.online.value = false;
    const { unmount } = render(<ShowUsesSwitches showId="show-1" />);
    const toggle = screen.getByRole('switch', { name: PRIVATE });
    expect(toggle).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(toggle);
    expect(hoisted.privacyMutate).not.toHaveBeenCalled();
    unmount();

    hoisted.online.value = true;
    hoisted.settings.data = undefined;
    render(<ShowUsesSwitches showId="show-1" />);
    expect(screen.getByRole('switch', { name: PRIVATE })).toHaveAttribute('aria-disabled', 'true');
  });
});
