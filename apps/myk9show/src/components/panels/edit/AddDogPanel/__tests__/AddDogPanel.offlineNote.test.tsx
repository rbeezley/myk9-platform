/**
 * MYK9-3137: a new dog saved at the table with no internet carries a plain note that its
 * registration number is checked when the laptop reconnects. Online, or not saving to the
 * device, there is no note.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { UserRole } from '@/types/auth-types';
import { NetworkConnectivityContext } from '@/hooks/useNetworkStatus';
import { AddDogPanel } from '../index';
import { resetQuickCreateMocks } from '@/test/quickCreate/quickCreateFlowMocks';

vi.mock('@/hooks/usePeopleQuery', () => ({
  usePeopleQuery: () => ({ data: [], isLoading: false }),
}));
vi.mock(
  '@/hooks/useDogStoreCompat',
  async () => (await import('@/test/quickCreate/quickCreateFlowMocks')).dogStoreModule
);
vi.mock(
  '@/components/ui/popover',
  async () => (await import('@/test/quickCreate/quickCreateFlowMocks')).popoverModule
);

beforeEach(() => {
  resetQuickCreateMocks();
});

const renderPanel = (isOnline: boolean, offlineFirst: boolean) =>
  render(
    <NetworkConnectivityContext.Provider value={{ isOnline }}>
      <AddDogPanel
        open
        onClose={vi.fn()}
        onDogCreated={vi.fn()}
        userRole={UserRole.SECRETARY}
        currentUserPersonId="person-1"
        variant="inline"
        offlineFirst={offlineFirst}
      />
    </NetworkConnectivityContext.Provider>
  );

describe('Add Dog offline note (MYK9-3137)', () => {
  it('says the registration number is checked on reconnect when saving to the device offline', async () => {
    renderPanel(false, true);
    expect(await screen.findByTestId('offline-registration-note')).toHaveTextContent(
      'registration number is checked when the laptop reconnects'
    );
    expect(screen.getByTestId('offline-registration-note')).toHaveTextContent(
      'matched to that dog automatically'
    );
    expect(screen.getByTestId('offline-registration-note')).not.toHaveTextContent('asked');
  });

  it('has no note online', async () => {
    renderPanel(true, true);
    await screen.findByRole('combobox', { name: /Registration Organization/ });
    expect(screen.queryByTestId('offline-registration-note')).toBeNull();
  });

  it('has no note when the dog is not saved to the device', async () => {
    renderPanel(false, false);
    await screen.findByRole('combobox', { name: /Registration Organization/ });
    expect(screen.queryByTestId('offline-registration-note')).toBeNull();
  });
});
