import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
  applyDirectoryAccessChange,
  applyDirectoryClosed,
  planDirectoryAccessChange,
  readLastDirectoryAccess,
  replicaPredatesSession,
  writeLastDirectoryAccess,
  type DirectoryPruners,
  type DirectoryRefreshers,
} from './directoryAccessReconcile';

function refreshers(overrides: Partial<DirectoryRefreshers> = {}): DirectoryRefreshers {
  return {
    fullDogSync: vi.fn().mockResolvedValue({ success: true }),
    fullRegistrationSync: vi.fn().mockResolvedValue({ success: true }),
    reloadPeople: vi.fn().mockResolvedValue(true),
    ...overrides,
  };
}

function pruners(overrides: Partial<DirectoryPruners> = {}): DirectoryPruners {
  return {
    serverStillAllows: vi.fn().mockResolvedValue(false),
    pruneDogs: vi.fn().mockResolvedValue(true),
    pruneRegistrations: vi.fn().mockResolvedValue(true),
    prunePeople: vi.fn().mockResolvedValue(true),
    ...overrides,
  };
}

describe('planDirectoryAccessChange', () => {
  it('refreshes when this device saw the directory closed and now sees it open', () => {
    expect(planDirectoryAccessChange(false, true, false)).toBe('opened');
    expect(planDirectoryAccessChange(true, true, true)).toBe('none');
  });

  it('with no answer recorded, refreshes only a replica synced before this session', () => {
    expect(planDirectoryAccessChange(null, true, true)).toBe('opened');
    expect(planDirectoryAccessChange(null, true, false)).toBe('none');
  });

  it('prunes when this device saw the directory open and now sees it closed (MYK9-3414)', () => {
    expect(planDirectoryAccessChange(true, false, true)).toBe('closed');
  });

  it('finishes an unfinished removal, or refreshes if access came back first', () => {
    expect(planDirectoryAccessChange('unsettled', false, false)).toBe('closed');
    expect(planDirectoryAccessChange('unsettled', true, false)).toBe('opened');
  });

  it('does nothing while the directory is closed', () => {
    expect(planDirectoryAccessChange(null, false, true)).toBe('none');
    expect(planDirectoryAccessChange(false, false, true)).toBe('none');
  });
});

describe('replicaPredatesSession', () => {
  it('is true only for a full sync before the session started', () => {
    expect(replicaPredatesSession(100, 200)).toBe(true);
    expect(replicaPredatesSession(300, 200)).toBe(false);
    expect(replicaPredatesSession(0, 200)).toBe(false);
    expect(replicaPredatesSession(undefined, 200)).toBe(false);
  });
});

describe('last directory access storage', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('round-trips per account', () => {
    expect(readLastDirectoryAccess('u1')).toBeNull();
    writeLastDirectoryAccess('u1', false);
    writeLastDirectoryAccess('u2', true);
    expect(readLastDirectoryAccess('u1')).toBe(false);
    expect(readLastDirectoryAccess('u2')).toBe(true);
  });
});

describe('applyDirectoryAccessChange', () => {
  it('runs full dog and registration syncs and reloads people when opened', async () => {
    const r = refreshers();
    await expect(applyDirectoryAccessChange('opened', r)).resolves.toBe(true);
    expect(r.fullDogSync).toHaveBeenCalledTimes(1);
    expect(r.fullRegistrationSync).toHaveBeenCalledTimes(1);
    expect(r.reloadPeople).toHaveBeenCalledTimes(1);
  });

  it('reports failure when a full sync fails, so it is retried', async () => {
    const r = refreshers({ fullDogSync: vi.fn().mockResolvedValue({ success: false }) });
    await expect(applyDirectoryAccessChange('opened', r)).resolves.toBe(false);
  });

  it('reports failure when the people directory did not load completely', async () => {
    const r = refreshers({ reloadPeople: vi.fn().mockResolvedValue(false) });
    await expect(applyDirectoryAccessChange('opened', r)).resolves.toBe(false);
  });

  it('reports failure when a refresher throws', async () => {
    const r = refreshers({ reloadPeople: vi.fn().mockRejectedValue(new Error('offline')) });
    await expect(applyDirectoryAccessChange('opened', r)).resolves.toBe(false);
  });

  it('does nothing for none', async () => {
    const r = refreshers();
    await expect(applyDirectoryAccessChange('none', r)).resolves.toBe(true);
    expect(r.fullDogSync).not.toHaveBeenCalled();
  });
});

describe('applyDirectoryClosed (MYK9-3414)', () => {
  it('removes nothing when the server still allows the directory', async () => {
    const p = pruners({ serverStillAllows: vi.fn().mockResolvedValue(true) });
    const onConfirmed = vi.fn();
    await expect(applyDirectoryClosed(p, onConfirmed)).resolves.toBe('still-open');
    expect(onConfirmed).not.toHaveBeenCalled();
    expect(p.pruneDogs).not.toHaveBeenCalled();
    expect(p.prunePeople).not.toHaveBeenCalled();
  });

  it('removes nothing when the server cannot be asked', async () => {
    const p = pruners({ serverStillAllows: vi.fn().mockRejectedValue(new Error('offline')) });
    await expect(applyDirectoryClosed(p, vi.fn())).resolves.toBe('retry');
    expect(p.pruneDogs).not.toHaveBeenCalled();
  });

  it('records the removal as started before removing anything', async () => {
    const order: string[] = [];
    const p = pruners({
      pruneDogs: vi.fn(async () => (order.push('dogs'), true)),
    });
    await expect(applyDirectoryClosed(p, () => order.push('confirmed'))).resolves.toBe('done');
    expect(order).toEqual(['confirmed', 'dogs']);
    expect(p.pruneRegistrations).toHaveBeenCalled();
    expect(p.prunePeople).toHaveBeenCalled();
  });

  it.each(['pruneDogs', 'pruneRegistrations', 'prunePeople'] as const)(
    'asks for a retry, and still runs the rest, when %s is incomplete or throws',
    async step => {
      for (const result of [
        vi.fn().mockResolvedValue(false),
        vi.fn().mockRejectedValue(new Error('x')),
      ]) {
        const p = pruners({ [step]: result });
        await expect(applyDirectoryClosed(p, vi.fn())).resolves.toBe('retry');
        expect(p.pruneDogs).toHaveBeenCalled();
        expect(p.pruneRegistrations).toHaveBeenCalled();
        expect(p.prunePeople).toHaveBeenCalled();
      }
    }
  );
});
