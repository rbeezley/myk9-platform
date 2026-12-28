/**
 * MYK9-2709: the show-wide results privacy switch (MYK9-969) lives in Edit show > "This show
 * uses…" now that the Visibility settings sheet is gone. It only ever adds privacy.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, userEvent } from '@/test/utils/testUtils';
import { useShowStore } from '@/store/showStore';
import { ShowUsesSwitches } from './ShowUsesSwitches';
import { StagedCardsHarness } from '@/test/utils/stagedCardsHarness';

type Settings = { selfCheckinEnabled: boolean; resultsPrivate: boolean };

const hoisted = vi.hoisted(() => ({
  settings: {
    data: { selfCheckinEnabled: true, resultsPrivate: false } as Settings | undefined,
    isError: false,
  },
  refetch: vi.fn(),
  privacyMutate: vi.fn(),
  online: { value: true },
  reachable: { value: true },
}));

vi.mock('@/hooks/queries/useShowSettingsDatabase', () => ({
  useShowSettings: () => ({ ...hoisted.settings, refetch: hoisted.refetch }),
}));
vi.mock('@/hooks/mutations/useShowSettingsMutations', () => ({
  useUpdateShowCheckin: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateShowResultsPrivacy: () => ({ mutateAsync: hoisted.privacyMutate, isPending: false }),
}));
// Both connection inputs, so browser-offline and server-unreachable are
// each covered (MYK9-864).
vi.mock('@/hooks/useNetworkStatus', () => ({
  useIsOnline: () => hoisted.online.value,
}));
vi.mock('@/lib/serverReachability', () => ({
  useServerReachable: () => hoisted.reachable.value,
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const PRIVATE = "Keep this show's results private";

describe('ShowUsesSwitches results privacy (MYK9-969, MYK9-2709)', () => {
  beforeEach(() => {
    hoisted.privacyMutate.mockReset();
    hoisted.refetch.mockReset();
    hoisted.settings.data = { selfCheckinEnabled: true, resultsPrivate: false };
    hoisted.settings.isError = false;
    hoisted.online.value = true;
    hoisted.reachable.value = true;
    useShowStore.setState({ shows: [{ id: 'show-1' }], updateShow: vi.fn() } as never);
  });

  it('is off for a show that follows each exhibitor, and turning it on keeps the show private', async () => {
    render(
      <StagedCardsHarness>
        <ShowUsesSwitches showId="show-1" />
      </StagedCardsHarness>
    );
    const toggle = screen.getByRole('switch', { name: PRIVATE });
    expect(toggle).not.toBeChecked();
    await userEvent.click(toggle);
    await userEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    expect(hoisted.privacyMutate).toHaveBeenCalledWith({ showId: 'show-1', resultsPrivate: true });
  });

  it('says reports are unchanged when the show is private', () => {
    hoisted.settings.data = { selfCheckinEnabled: true, resultsPrivate: true };
    render(
      <StagedCardsHarness>
        <ShowUsesSwitches showId="show-1" />
      </StagedCardsHarness>
    );
    expect(screen.getByRole('switch', { name: PRIVATE })).toBeChecked();
    expect(screen.getByText(/Reports are unchanged/)).toBeInTheDocument();
  });

  it('cannot be flipped with the browser offline', async () => {
    hoisted.online.value = false;
    render(
      <StagedCardsHarness>
        <ShowUsesSwitches showId="show-1" />
      </StagedCardsHarness>
    );
    const toggle = screen.getByRole('switch', { name: PRIVATE });
    expect(toggle).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(toggle);
    expect(hoisted.privacyMutate).not.toHaveBeenCalled();
  });

  it('cannot be flipped while the browser is online but the server is unreachable', async () => {
    hoisted.reachable.value = false;
    render(
      <StagedCardsHarness>
        <ShowUsesSwitches showId="show-1" />
      </StagedCardsHarness>
    );
    const toggle = screen.getByRole('switch', { name: PRIVATE });
    expect(toggle).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(toggle);
    expect(hoisted.privacyMutate).not.toHaveBeenCalled();
  });

  it('shows no switch, on or off, until the setting is known', () => {
    hoisted.settings.data = undefined;
    render(
      <StagedCardsHarness>
        <ShowUsesSwitches showId="show-1" />
      </StagedCardsHarness>
    );
    expect(screen.queryByRole('switch', { name: PRIVATE })).not.toBeInTheDocument();
    expect(screen.getByText(PRIVATE)).toBeInTheDocument();
    expect(screen.getByText('Privacy setting unavailable right now.')).toBeInTheDocument();
    expect(screen.queryByText(/own privacy setting decides/)).not.toBeInTheDocument();
  });

  it('says a failed first read failed and offers Try again', async () => {
    hoisted.settings.data = undefined;
    hoisted.settings.isError = true;
    render(
      <StagedCardsHarness>
        <ShowUsesSwitches showId="show-1" />
      </StagedCardsHarness>
    );
    expect(screen.getByText(/Couldn't load self check-in and results privacy/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(hoisted.refetch).toHaveBeenCalledTimes(1);
  });

  it('warns that cached values may be out of date when a refresh fails', () => {
    hoisted.settings.isError = true;
    render(
      <StagedCardsHarness>
        <ShowUsesSwitches showId="show-1" />
      </StagedCardsHarness>
    );
    expect(screen.getByRole('switch', { name: PRIVATE })).not.toBeChecked();
    expect(screen.getByText(/They may be out of date/)).toBeInTheDocument();
  });
});
