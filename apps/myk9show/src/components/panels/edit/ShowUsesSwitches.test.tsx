import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, userEvent, waitFor } from '@/test/utils/testUtils';
import { useShowStore } from '@/store/showStore';
import { ShowUsesSwitches } from './ShowUsesSwitches';
import { StagedCardsHarness } from '@/test/utils/stagedCardsHarness';

const hoisted = vi.hoisted(() => ({
  settings: {
    data: { selfCheckinEnabled: true, resultsPrivate: false } as
      { selfCheckinEnabled: boolean; resultsPrivate: boolean } | undefined,
  },
  checkinMutate: vi.fn(async () => undefined),
  online: { value: true },
}));

vi.mock('@/hooks/queries/useShowSettingsDatabase', () => ({
  useShowSettings: () => hoisted.settings,
}));
vi.mock('@/hooks/mutations/useShowSettingsMutations', () => ({
  useUpdateShowCheckin: () => ({ mutateAsync: hoisted.checkinMutate, isPending: false }),
  useUpdateShowResultsPrivacy: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock('@/hooks/useNetworkStatus', () => ({ useIsOnline: () => hoisted.online.value }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const updateShow = vi.fn(async () => undefined);

function seedShow(flags: Record<string, boolean> = {}) {
  useShowStore.setState({ shows: [{ id: 'show-1', ...flags }], updateShow } as never);
}

describe('ShowUsesSwitches (MYK9-1685)', () => {
  beforeEach(() => {
    updateShow.mockClear();
    hoisted.checkinMutate.mockClear();
    hoisted.settings.data = { selfCheckinEnabled: true, resultsPrivate: false };
    hoisted.online.value = true;
    seedShow();
  });

  it('renders the heading and all five switches with their defaults', () => {
    render(
      <StagedCardsHarness>
        <ShowUsesSwitches showId="show-1" />
      </StagedCardsHarness>
    );

    expect(screen.getByRole('heading', { name: 'This show uses…' })).toBeInTheDocument();
    expect(screen.getAllByRole('switch')).toHaveLength(5);
    expect(screen.getByRole('switch', { name: 'Exhibitor self check-in' })).toBeChecked();
    expect(screen.getByRole('switch', { name: 'Judges score on devices' })).toBeChecked();
    // Unknown reads as on, like the Actions rows that stay visible until the value arrives.
    expect(screen.getByRole('switch', { name: 'Emailed before-trial packet' })).toBeChecked();
    expect(screen.getByRole('switch', { name: 'Volunteer tracking' })).toBeChecked();
    expect(screen.queryByRole('switch', { name: 'Public landing page' })).toBeNull();
    // The own-premium switch is in Premium (MYK9-3661).
    expect(screen.queryByRole('switch', { name: 'We publish our own premium list' })).toBeNull();
  });

  it.each([
    ['Judges score on devices', 'usesDeviceScoring', false, { usesDeviceScoring: true }],
    ['Emailed before-trial packet', 'usesPaperPacket', true, { usesPaperPacket: false }],
    ['Volunteer tracking', 'usesVolunteers', true, { usesVolunteers: false }],
  ])('toggling "%s" saves %s=%s through updateShow', async (label, field, next, seed) => {
    seedShow(seed);
    render(
      <StagedCardsHarness>
        <ShowUsesSwitches showId="show-1" />
      </StagedCardsHarness>
    );

    await userEvent.click(screen.getByRole('switch', { name: label }));
    await userEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => expect(updateShow).toHaveBeenCalledWith('show-1', { [field]: next }));
    expect(updateShow).toHaveBeenCalledTimes(1);
  });

  it('toggling self check-in calls the self check-in mutation, not updateShow', async () => {
    render(
      <StagedCardsHarness>
        <ShowUsesSwitches showId="show-1" />
      </StagedCardsHarness>
    );

    await userEvent.click(screen.getByRole('switch', { name: 'Exhibitor self check-in' }));
    expect(hoisted.checkinMutate).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() =>
      expect(hoisted.checkinMutate).toHaveBeenCalledWith({ showId: 'show-1', enabled: false })
    );
    expect(updateShow).not.toHaveBeenCalled();
  });

  it('disables self check-in with a reason while offline, leaving the others editable', () => {
    hoisted.online.value = false;
    render(
      <StagedCardsHarness>
        <ShowUsesSwitches showId="show-1" />
      </StagedCardsHarness>
    );

    expect(screen.getByRole('switch', { name: 'Exhibitor self check-in' })).toHaveAttribute(
      'aria-disabled',
      'true'
    );
    // Self check-in and results privacy are both online-only writes, so each carries the note.
    expect(screen.getAllByText(/Needs a connection to change/)).toHaveLength(2);
    expect(screen.getByRole('switch', { name: 'Volunteer tracking' })).not.toHaveAttribute(
      'aria-disabled',
      'true'
    );
  });

  it('disables self check-in until its setting has loaded', () => {
    hoisted.settings.data = undefined;
    render(
      <StagedCardsHarness>
        <ShowUsesSwitches showId="show-1" />
      </StagedCardsHarness>
    );

    expect(screen.getByRole('switch', { name: 'Exhibitor self check-in' })).toHaveAttribute(
      'aria-disabled',
      'true'
    );
  });
});
