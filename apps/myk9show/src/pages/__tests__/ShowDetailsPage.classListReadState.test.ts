import { describe, expect, it } from 'vitest';
import { resolveClassListReadState } from '../ShowDetailsPage.entryInventory';

const cold = {
  hasClassInventory: null,
  storeTrialCount: 0,
  trialClassesReadStatus: 'ready',
  publicTrialsResolved: false,
  publicReadFailed: false,
  effectiveTrialCount: 0,
} as const;

describe('resolveClassListReadState (MYK9-3429)', () => {
  it.each([
    ['a cold device still reading the server', {}, 'loading'],
    [
      'trials read, classes still coming',
      { publicTrialsResolved: true, effectiveTrialCount: 2 },
      'loading',
    ],
    ['a failed server read', { publicReadFailed: true }, 'error'],
    [
      'a failed class read on the device',
      { storeTrialCount: 2, trialClassesReadStatus: 'error' },
      'error',
    ],
    ['a show with no trials', { publicTrialsResolved: true }, 'ready'],
    ['a list known to be empty', { hasClassInventory: false }, 'ready'],
  ] as const)('%s', (_name, input, expected) => {
    expect(resolveClassListReadState({ ...cold, ...input })).toBe(expected);
  });
});
