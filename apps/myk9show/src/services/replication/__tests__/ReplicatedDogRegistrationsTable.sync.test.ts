/**
 * The registrations changes pass (MYK9-1090, plan §1): exact column list,
 * no scope, keyset paging, the first sync is a full one, and a clean row
 * takes the server's copy.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureConflictSurfacing, databaseManager } from '@myk9/replication';
import { ReplicatedDogRegistrationsTable } from '../ReplicatedDogRegistrationsTable';
import {
  REGISTRATION_UPDATE_COLUMNS,
  registrationToDbRow,
  rowToRegistration,
} from '../dogRegistrationRows';
import { getTableOwnership } from '../scopeAccountStamp';
import { installRegistrationsServer, newServer, serverRow } from './dogRegistrationFixtures';

vi.mock('@myk9/core', () => ({
  logger: { log: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

/** Pinned literally, not imported: the test must fail if the list drifts. */
const EXPECTED_SELECT =
  'id, dog_id, organization, registration_number, registration_date, verified, created_at, updated_at, registered_name, breed, variety, status, application_number, submission_date, certificate, is_primary, version';

let table: ReplicatedDogRegistrationsTable;

beforeEach(async () => {
  await databaseManager.reset();
  table = new ReplicatedDogRegistrationsTable();
});

afterEach(async () => {
  await databaseManager.reset();
});

describe('registrations changes pass', () => {
  it('reads the exact column list with no scope filter, paged by (updated_at, id)', async () => {
    const full = Array.from({ length: 1000 }, (_, i) =>
      serverRow({ id: `reg-${String(i).padStart(4, '0')}`, updated_at: '2026-10-01T00:00:00Z' })
    );
    const server = newServer({
      changePages: [full, [serverRow({ id: 'reg-last', updated_at: '2026-10-02T00:00:00Z' })]],
      // The ID pass sees the same rows, so it removes nothing.
      idPages: [full.map(({ id }) => ({ id })), [{ id: 'reg-last' }]],
    });
    installRegistrationsServer(server);

    const result = await table.sync();

    expect(result.success).toBe(true);
    const selects = server.calls.filter(c => c.method === 'select').map(c => c.args[0]);
    expect(selects.slice(0, 2)).toEqual([EXPECTED_SELECT, EXPECTED_SELECT]);
    expect(selects.some(columns => String(columns).includes('*'))).toBe(false);
    expect(server.calls.some(c => c.method === 'eq')).toBe(false);
    expect(server.calls.find(c => c.method === 'gt')?.args[0]).toBe('updated_at');
    expect(server.calls.find(c => c.method === 'or')?.args[0]).toBe(
      'updated_at.gt.2026-10-01T00:00:00Z,and(updated_at.eq.2026-10-01T00:00:00Z,id.gt.reg-0999)'
    );
    expect(
      server.calls
        .filter(c => c.method === 'order')
        .map(c => c.args[0])
        .slice(0, 2)
    ).toEqual(['updated_at', 'id']);
    expect(await table.get('reg-last')).toMatchObject({ dogId: 'dog-1' });
  });

  it('fetches every row on the first sync even when offline-created placeholders are present', async () => {
    await table.createLocalRegistrationsForDog('dog-offline', [
      {
        organization: 'AKC',
        number: 'SR1',
        registeredName: 'Placeholder',
        type: 'Beagle',
        status: 'active',
      },
    ]);
    const server = newServer({ changePages: [[serverRow()]], idPages: [[{ id: 'reg-1' }]] });
    installRegistrationsServer(server);

    await table.sync();

    expect(server.calls.find(c => c.method === 'gt')?.args).toEqual([
      'updated_at',
      new Date(0).toISOString(),
    ]);
    expect(await table.get('reg-1')).toMatchObject({ dogId: 'dog-1' });
  });

  it('replaces a clean local row with the server copy', async () => {
    await table.applyServerRows([serverRow({ registered_name: 'Old Name', version: 2 })]);
    installRegistrationsServer(
      newServer({
        changePages: [[serverRow({ registered_name: 'New Name', version: 3 })]],
        idPages: [[{ id: 'reg-1' }]],
      })
    );

    await table.sync();

    expect(await table.get('reg-1')).toMatchObject({ registeredName: 'New Name' });
    expect((await table.getReplicatedRow('reg-1'))?.serverVersion).toBe(3);
  });

  it('raises a conflict when the server changed a field this device is still editing', async () => {
    configureConflictSurfacing(true);
    try {
      await table.applyServerRows([serverRow({ registered_name: 'Base', version: 2 })]);
      const local = await table.get('reg-1');
      await table.set('reg-1', { ...local!, registeredName: 'Mine' }, true);
      installRegistrationsServer(
        newServer({
          changePages: [[serverRow({ registered_name: 'Theirs', version: 3 })]],
          idPages: [[{ id: 'reg-1' }]],
        })
      );

      await table.sync();

      const row = await table.getReplicatedRow('reg-1');
      expect(row?.syncStatus).toBe('conflict');
      expect(row?.data.registeredName).toBe('Mine');
    } finally {
      configureConflictSurfacing(false);
    }
  });
});

// MYK9-3762: the rows survive sign-out, so the copy remembers who downloaded it.
describe('registrations account stamp', () => {
  const signIn = (userId: string) =>
    vi.spyOn(table, 'getCurrentAuthUserId').mockResolvedValue(userId);
  const serve = () => {
    const server = newServer({ changePages: [[serverRow()]], idPages: [[{ id: 'reg-1' }]] });
    installRegistrationsServer(server);
    return server;
  };
  const since = (server: ReturnType<typeof serve>) =>
    server.calls.find(c => c.method === 'gt')?.args[1];

  it('re-downloads everything for another account, then stamps it', async () => {
    signIn('exhibitor');
    serve();
    await table.sync();
    expect(await getTableOwnership(table)).toBe('owned');

    signIn('secretary');
    expect(await getTableOwnership(table)).toBe('foreign');
    const server = serve();
    await table.sync();

    expect(since(server)).toBe(new Date(0).toISOString());
    expect(await getTableOwnership(table)).toBe('owned');
  });

  const expectedRows = async () => (await table.getSyncMetadata())?.expectedRemoteRows;

  it("never gives a new account the last account's server count", async () => {
    signIn('exhibitor');
    serve().remoteCount = 1;
    await table.sync();
    expect(await expectedRows()).toBe(1);

    signIn('secretary');
    serve();
    await table.sync();

    // The secretary's count could not be read: unknown, so the badge is not ready.
    expect(await expectedRows()).toBeUndefined();
    // "Save for show day" forces a full pass, which counts again.
    serve().remoteCount = 5;
    await table.sync(undefined, { forceFullSync: true });
    expect(await expectedRows()).toBe(5);
  });

  it('records nothing for an account that changed while the pass ran', async () => {
    // The pass starts as one account and ends as another.
    signIn('secretary').mockResolvedValueOnce('exhibitor');
    serve().remoteCount = 1;

    await table.sync();

    expect(await expectedRows()).toBeUndefined();
    expect((await table.getSyncMetadata())?.syncedByAuthUserId).toBeUndefined();
  });

  it('stays incremental for the same account', async () => {
    signIn('secretary');
    serve();
    await table.sync();
    const server = serve();

    await table.sync();

    expect(since(server)).not.toBe(new Date(0).toISOString());
  });
});

// The ID pass is a side effect: a failed hydration never fails the download.
describe('registrations ID pass inside sync', () => {
  it('keeps a successful changes pass successful when a missing id cannot be fetched', async () => {
    const server = newServer({
      changePages: [[serverRow({ id: 'r1' })]],
      idPages: [[{ id: 'r1' }, { id: 'r-new' }]],
    });
    server.failIdLookups = true;
    installRegistrationsServer(server);

    const result = await table.sync();

    expect(result.success).toBe(true);
    expect(await table.get('r1')).not.toBeNull();
  });
});

describe('registrations row mapping', () => {
  it('round-trips every read column through the local row', () => {
    const { version, ...readColumns } = serverRow({ variety: 'Rough', certificate: 'c.pdf' });

    expect(version).toBe(3);
    expect(
      registrationToDbRow(rowToRegistration(serverRow({ variety: 'Rough', certificate: 'c.pdf' })))
    ).toEqual(readColumns);
  });

  it('builds an UPDATE payload from the allowlisted columns only', async () => {
    await table.applyServerRows([serverRow()]);
    const payload = (
      table as unknown as { rebuildUpdatePayload: (row: unknown) => Record<string, unknown> }
    ).rebuildUpdatePayload(await table.get('reg-1'));

    expect(Object.keys(payload).sort()).toEqual([...REGISTRATION_UPDATE_COLUMNS].sort());
  });

  it('re-fetches rows by id with the same column list', async () => {
    const server = newServer({ rows: [serverRow()] });
    installRegistrationsServer(server);
    const adapter = (
      table as unknown as {
        getRowRefetchAdapter: () => { fetchRowsById: (ids: string[]) => Promise<unknown[]> };
      }
    ).getRowRefetchAdapter();

    await expect(adapter.fetchRowsById(['reg-1'])).resolves.toHaveLength(1);
    expect(server.calls[0]).toEqual({ method: 'select', args: [EXPECTED_SELECT] });
    expect(server.calls[1]).toEqual({ method: 'in', args: ['id', ['reg-1']] });
  });
});
