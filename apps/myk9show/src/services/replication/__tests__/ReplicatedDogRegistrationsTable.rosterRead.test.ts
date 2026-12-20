/**
 * MYK9-3257: what the online roster may take from the registrations replica. Only rows with no
 * unsent work, for dogs with none at all, so the answer matches a server read; and a pass stamp that
 * lives in memory, because the stored watermark is the newest row's server `updated_at`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureConflictSurfacing, databaseManager } from '@myk9/replication';
import { replicatedDogRegistrationsTable as table } from '../ReplicatedDogRegistrationsTable';
import { installRegistrationsServer, newServer, serverRow } from './dogRegistrationFixtures';
import {
  createRegistrationQueueHarness,
  setDeviceOnline,
  type RegistrationQueueHarness,
} from './registrationQueueHarness';

vi.mock('@myk9/core', () => ({
  logger: { log: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

let queue: RegistrationQueueHarness;

beforeEach(async () => {
  await databaseManager.reset();
  configureConflictSurfacing(true);
  queue = createRegistrationQueueHarness();
  installRegistrationsServer(newServer());
  await table.applyServerRows([
    serverRow({ id: 'reg-1', dog_id: 'dog-1', organization: 'AKC', registration_number: 'A1' }),
    serverRow({ id: 'reg-2', dog_id: 'dog-2', organization: 'AKC', registration_number: 'A2' }),
    serverRow({ id: 'reg-3', dog_id: 'dog-3', organization: 'AKC', registration_number: 'A3' }),
  ]);
  setDeviceOnline(false);
});

afterEach(async () => {
  setDeviceOnline(true);
  await queue.destroy();
  configureConflictSurfacing(false);
  await databaseManager.reset();
});

const idsFor = async (dogIds: string[]) =>
  (await table.getServerBackedRegistrationsForDogs(dogIds)).map(row => row.id).sort();

describe('getServerBackedRegistrationsForDogs', () => {
  it('returns the server rows of the dogs asked for', async () => {
    expect(await idsFor(['dog-1', 'dog-2'])).toEqual(['reg-1', 'reg-2']);
  });

  it('leaves out a dog with a queued add, so the caller asks the server for it', async () => {
    await table.addRegistration({
      dog_id: 'dog-1',
      organization: 'UKC',
      registration_number: 'U1',
    });
    expect(await idsFor(['dog-1', 'dog-2'])).toEqual(['reg-2']);
  });

  it('leaves out a dog whose only registration has a queued delete', async () => {
    await table.deleteRegistration('reg-1');
    expect(await idsFor(['dog-1', 'dog-2'])).toEqual(['reg-2']);
  });

  it('answers nothing for no dogs', async () => {
    expect(await table.getServerBackedRegistrationsForDogs([])).toEqual([]);
  });
});

describe('lastCompletedSyncAt', () => {
  it('is null until a pass finishes on this page load, then the time it finished', async () => {
    expect(await table.lastCompletedSyncAt()).toBeNull();
    setDeviceOnline(true);
    installRegistrationsServer(newServer({ remoteCount: 3, idPages: [[]] }));
    const before = Date.now();
    expect((await table.sync()).success).toBe(true);
    const stamped = await table.lastCompletedSyncAt();
    expect(stamped).not.toBeNull();
    expect(stamped!).toBeGreaterThanOrEqual(before);
  });
});
