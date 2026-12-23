import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
  applyDirectoryAccessChange,
  planDirectoryAccessChange,
  readLastDirectoryAccess,
  writeLastDirectoryAccess,
  type DirectoryRefreshers,
} from './directoryAccessReconcile';

function refreshers(overrides: Partial<DirectoryRefreshers> = {}): DirectoryRefreshers {
  return {
    fullDogSync: vi.fn().mockResolvedValue({ success: true }),
    fullRegistrationSync: vi.fn().mockResolvedValue({ success: true }),
    pruneDogs: vi.fn().mockResolvedValue(0),
    reloadPeople: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe('planDirectoryAccessChange', () => {
  it('opens only after a recorded closed answer', () => {
    expect(planDirectoryAccessChange(false, true)).toBe('opened');
    expect(planDirectoryAccessChange(true, true)).toBe('none');
    expect(planDirectoryAccessChange(null, true)).toBe('none');
  });

  it('closes when first seen closed or after an open answer', () => {
    expect(planDirectoryAccessChange(null, false)).toBe('closed');
    expect(planDirectoryAccessChange(true, false)).toBe('closed');
    expect(planDirectoryAccessChange(false, false)).toBe('none');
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
    expect(r.pruneDogs).not.toHaveBeenCalled();
  });

  it('reports failure when a full sync fails, so it is retried', async () => {
    const r = refreshers({ fullDogSync: vi.fn().mockResolvedValue({ success: false }) });
    await expect(applyDirectoryAccessChange('opened', r)).resolves.toBe(false);
  });

  it('prunes dogs and reloads people when closed', async () => {
    const r = refreshers();
    await expect(applyDirectoryAccessChange('closed', r)).resolves.toBe(true);
    expect(r.pruneDogs).toHaveBeenCalledTimes(1);
    expect(r.reloadPeople).toHaveBeenCalledTimes(1);
    expect(r.fullDogSync).not.toHaveBeenCalled();
  });

  it('reports failure when a refresher throws', async () => {
    const r = refreshers({ reloadPeople: vi.fn().mockRejectedValue(new Error('offline')) });
    await expect(applyDirectoryAccessChange('closed', r)).resolves.toBe(false);
  });

  it('does nothing for none', async () => {
    const r = refreshers();
    await expect(applyDirectoryAccessChange('none', r)).resolves.toBe(true);
    expect(r.pruneDogs).not.toHaveBeenCalled();
    expect(r.fullDogSync).not.toHaveBeenCalled();
  });
});
