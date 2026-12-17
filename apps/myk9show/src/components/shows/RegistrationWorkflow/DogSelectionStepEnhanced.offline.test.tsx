/**
 * MYK9-3137: with no internet, the dog step must list the dogs saved on this device. It runs the
 * REAL loading path (useDogStoreCompat -> useDogsQuery -> getAllDogs -> device replica), with only
 * the server and the replica's storage faked. The server fake never answers, as a request does
 * while the read layer waits out its retries: the list may not wait for it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { onlineManager } from '@tanstack/react-query';
import { render, userEvent } from '@/test/utils/testUtils';
import { UserRole } from '@/types/auth-types';
import { NetworkConnectivityContext } from '@/hooks/useNetworkStatus';
import { DogSelectionStepEnhanced } from './DogSelectionStepEnhanced';

const fake = vi.hoisted(() => ({ serverCalls: 0 }));

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    userWithRoles: { id: 'u1', roles: ['secretary'] },
    hasRole: (role: string) => role === 'secretary',
  }),
}));
vi.mock('@/hooks/useCurrentPersonId', () => ({ useCurrentPersonId: () => 'person-sec' }));
vi.mock('@/hooks/useRegistrationPermissions', () => ({
  useRegistrationPermissions: () => ({
    user: { id: 'u1' },
    roles: [UserRole.SECRETARY],
    canBulkOperations: true,
    canCreateExhibitor: true,
    getMaxDogsPerRegistration: () => 50,
  }),
}));
vi.mock('@/hooks/useRegistrationContext', () => ({
  useRegistrationContext: () => ({
    workflowConfig: { features: { advancedSearch: true, createNew: true } },
  }),
}));
vi.mock('./QuickCreateFlow', () => ({ QuickCreateFlow: () => null }));
vi.mock('@/components/panels/edit', () => ({ AddDogPanel: () => null }));
vi.mock('@/hooks/queries/useDogsDatabase', async importActual => ({
  ...(await importActual<typeof import('@/hooks/queries/useDogsDatabase')>()),
  useDogsByOwnerQuery: () => ({ data: undefined, isError: false }),
}));
vi.mock('@/services/database/supabaseClient', async importActual => {
  const actual = await importActual<typeof import('@/services/database/supabaseClient')>();
  const never = () => {
    fake.serverCalls += 1;
    return new Promise(() => undefined);
  };
  const chain: Record<string, unknown> = {};
  for (const method of ['select', 'is', 'order', 'limit', 'gt', 'in', 'or', 'eq', 'abortSignal']) {
    chain[method] = () => chain;
  }
  chain.then = (resolve: () => unknown) => never().then(resolve);
  return {
    ...actual,
    supabase: { from: () => chain, rpc: never, auth: { getSession: never } },
  };
});
vi.mock('@/services/replication/ReplicatedDogsTable', async importActual => {
  const actual = await importActual<typeof import('@/services/replication/ReplicatedDogsTable')>();
  const rows = [
    { id: 'dog-1', name: 'Scout', callName: 'Scout', breed: 'Beagle', ownerId: 'person-1' },
    { id: 'dog-2', name: 'Poppy', callName: 'Poppy', breed: 'Beagle', ownerId: 'person-2' },
  ];
  return {
    ...actual,
    replicatedDogsTable: {
      ...actual.replicatedDogsTable,
      getAllDogsWithStatus: vi.fn(async () => ({ rows, cold: false })),
      getAllDogs: vi.fn(async () => rows),
    },
  };
});
vi.mock('@/services/replication/ReplicatedDogRegistrationsTable', async importActual => {
  const actual =
    await importActual<typeof import('@/services/replication/ReplicatedDogRegistrationsTable')>();
  return {
    ...actual,
    replicatedDogRegistrationsTable: {
      ...actual.replicatedDogRegistrationsTable,
      getRegistrationsForDogs: vi.fn(async () => []),
      getUnsentWorkForDogs: vi.fn(async () => []),
    },
  };
});

describe('dog step with no internet', () => {
  beforeEach(() => {
    fake.serverCalls = 0;
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    onlineManager.setOnline(false);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    onlineManager.setOnline(true);
  });

  it('lists the dogs saved on this device without waiting on the server', async () => {
    render(
      <NetworkConnectivityContext.Provider value={{ isOnline: false }}>
        <DogSelectionStepEnhanced selectedDogs={[]} onSelectionChange={vi.fn()} offlineFirst />
      </NetworkConnectivityContext.Provider>,
      { initialRoute: '/secretary/register/show-1' }
    );

    expect(await screen.findByText('Scout')).toBeInTheDocument();
    expect(screen.getByText('Poppy')).toBeInTheDocument();
    expect(screen.queryByRole('status', { name: 'Loading dogs' })).toBeNull();
    expect(fake.serverCalls).toBe(0);
  });

  it('says only this laptop is searched, and does not call the search broken', async () => {
    render(
      <NetworkConnectivityContext.Provider value={{ isOnline: false }}>
        <DogSelectionStepEnhanced selectedDogs={[]} onSelectionChange={vi.fn()} offlineFirst />
      </NetworkConnectivityContext.Provider>,
      { initialRoute: '/secretary/register/show-1' }
    );
    await screen.findByText('Scout');

    // Only the connectivity context says offline: the query manager stays online, so the
    // search query would run for real if the component did not hold it back.
    onlineManager.setOnline(true);
    await userEvent.type(screen.getByPlaceholderText(/Search all dogs/i), 'pop');

    expect(await screen.findByTestId('dog-search-device-only')).toHaveTextContent(
      'Searching only the dogs saved on this laptop'
    );
    expect(screen.getByTestId('dog-search-device-only')).toHaveTextContent(
      'Add it as a new dog and it will be checked when you reconnect.'
    );
    // Past the 300 ms debounce, where the server search would have fired.
    await new Promise(resolve => setTimeout(resolve, 450));
    await waitFor(() => expect(screen.getByText('Poppy')).toBeInTheDocument());
    expect(screen.queryByText('Scout')).toBeNull();
    expect(screen.queryByText('Dog search is unavailable right now.')).toBeNull();
    expect(fake.serverCalls).toBe(0);
  });

  it('does not offer to add a dog for later when this entry cannot save one offline', async () => {
    render(
      <NetworkConnectivityContext.Provider value={{ isOnline: false }}>
        <DogSelectionStepEnhanced selectedDogs={[]} onSelectionChange={vi.fn()} />
      </NetworkConnectivityContext.Provider>,
      { initialRoute: '/secretary/register/show-1' }
    );
    await screen.findByText('Scout');
    await userEvent.type(screen.getByPlaceholderText(/Search all dogs/i), 'pop');

    expect(await screen.findByTestId('dog-search-device-only')).not.toHaveTextContent('reconnect');
  });
});
