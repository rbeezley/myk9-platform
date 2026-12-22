import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ShowWaiver } from './clubWaivers';
import {
  clearShowWaiverCopies,
  knownShowWaiverList,
  rememberShowWaivers,
  showWaiverListKey,
} from './knownShowWaivers';

const auth = vi.hoisted(() => ({ userId: 'secretary-1' as string | null }));
vi.mock('@/services/database/persistedAuthUserId', () => ({
  readPersistedAuthUserId: () => auth.userId,
}));

const waiver = (title: string): ShowWaiver => ({
  waiverId: 'w-1',
  versionId: `v-${title}`,
  version: 1,
  title,
  body: 'I accept the risk.',
});
const save = (title: string) =>
  rememberShowWaivers('show-1', [waiver(title)], showWaiverListKey('show-1'));

describe('the offline copy of a show’s waivers (MYK9-3109)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    auth.userId = 'secretary-1';
  });

  it('is not offered to another account on the same device', () => {
    save('Liability');
    auth.userId = 'exhibitor-9';

    expect(knownShowWaiverList('show-1')).toBeNull();
  });

  it('is not saved when the account changed during the read', () => {
    const key = showWaiverListKey('show-1');
    auth.userId = 'exhibitor-9';

    rememberShowWaivers('show-1', [waiver('Liability')], key);

    expect(window.localStorage.getItem(key!)).toBeNull();
    expect(knownShowWaiverList('show-1')).toBeNull();
  });

  it('keeps no old list when the new one does not fit', () => {
    save('Liability');
    const real = window.localStorage.setItem.bind(window.localStorage);
    const spy = vi.spyOn(window.localStorage, 'setItem').mockImplementation((key, value) => {
      if (key.startsWith('myk9.showWaivers.v1:')) throw new Error('QuotaExceededError');
      real(key, value);
    });

    save('Liability and photo release');
    spy.mockRestore();

    expect(knownShowWaiverList('show-1')).toBeNull();
  });

  it('is dropped at sign-out', () => {
    save('Liability');

    clearShowWaiverCopies();

    expect(knownShowWaiverList('show-1')).toBeNull();
  });
});
