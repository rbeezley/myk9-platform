import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearJudgeListCopy,
  judgeListCopyKey,
  recallJudgeList,
  rememberJudgeList,
} from './judgeListDeviceCopy';

const account = vi.hoisted(() => ({ id: 'user-a' as string | null }));
vi.mock('@/services/database/persistedAuthUserId', () => ({
  readPersistedAuthUserId: () => account.id,
}));

const judge = {
  id: 'judge-1',
  firstName: 'Pat',
  lastName: 'Judge',
  email: 'pat@example.com',
  phone: '555-0100',
  judgeQualifications: [
    { status: 'Active', organization: 'AKC' },
    { status: 'Inactive', organization: 'UKC' },
  ],
};

describe('judge list device copy (MYK9-3139)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    account.id = 'user-a';
  });

  it('keeps names and active registries and returns them offline', () => {
    rememberJudgeList([judge], judgeListCopyKey());

    expect(recallJudgeList(judgeListCopyKey())).toEqual([
      {
        id: 'judge-1',
        firstName: 'Pat',
        lastName: 'Judge',
        judgeQualifications: [{ status: 'Active', organization: 'AKC' }],
      },
    ]);
  });

  it('never writes contact details to device storage', () => {
    const key = judgeListCopyKey();
    if (!key) throw new Error('expected a signed-in account');
    rememberJudgeList([judge], key);

    const stored = window.localStorage.getItem(key);
    expect(stored).not.toBeNull();
    expect(stored).toContain('Pat');
    expect(stored).not.toContain('pat@example.com');
    expect(stored).not.toContain('555-0100');
  });

  it('returns nothing for a different account', () => {
    rememberJudgeList([judge], judgeListCopyKey());
    account.id = 'user-b';

    expect(recallJudgeList(judgeListCopyKey())).toBeUndefined();
  });

  it('drops an answer that outlived its account', () => {
    const key = judgeListCopyKey();
    account.id = 'user-b';
    rememberJudgeList([judge], key);

    account.id = 'user-a';
    expect(recallJudgeList(key)).toBeUndefined();
  });

  it('is cleared on sign-out for every account', () => {
    rememberJudgeList([judge], judgeListCopyKey());
    account.id = 'user-b';
    rememberJudgeList([judge], judgeListCopyKey());

    clearJudgeListCopy();

    account.id = 'user-a';
    expect(recallJudgeList(judgeListCopyKey())).toBeUndefined();
    account.id = 'user-b';
    expect(recallJudgeList(judgeListCopyKey())).toBeUndefined();
  });

  it('reads damaged storage as no copy', () => {
    window.localStorage.setItem(judgeListCopyKey() as string, '{not json');
    expect(recallJudgeList(judgeListCopyKey())).toBeUndefined();
  });
});
