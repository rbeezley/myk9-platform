import { describe, expect, it } from 'vitest';

import {
  classifyAttentionRead,
  combineAttentionReads,
  type AttentionReadInput,
  type AttentionReadState,
} from '../attentionReadState';

const base: AttentionReadInput = { hasData: false, isFetching: false, isError: false };

describe('classifyAttentionRead (MYK9-3254)', () => {
  const cases: Array<[string, AttentionReadInput, AttentionReadState]> = [
    ['no data, fetching', { ...base, isFetching: true }, 'pending'],
    ['no data, failed', { ...base, isError: true }, 'failed'],
    ['no data, paused offline (not fetching, no error)', base, 'failed'],
    [
      'no data, retry in flight after an error',
      { ...base, isError: true, isFetching: true },
      'pending',
    ],
    ['data, idle', { ...base, hasData: true }, 'ready'],
    ['data, background refetch in flight', { ...base, hasData: true, isFetching: true }, 'ready'],
    [
      'data, failed refresh (rows kept; a floor is reported elsewhere)',
      { ...base, hasData: true, isError: true },
      'ready',
    ],
    [
      'cached data the hook calls unavailable, refetch in flight',
      { ...base, hasData: true, isFetching: true, dataUsable: false },
      'pending',
    ],
    [
      'cached data the hook calls unavailable, refetch failed',
      { ...base, hasData: true, isError: true, dataUsable: false },
      'failed',
    ],
    [
      'cached data the hook calls unavailable, nothing running',
      { ...base, hasData: true, dataUsable: false },
      'failed',
    ],
    ['switched off', { ...base, enabled: false }, 'ready'],
    ['switched off, even while fetching', { ...base, enabled: false, isFetching: true }, 'ready'],
  ];

  it.each(cases)('%s', (_name, input, expected) => {
    expect(classifyAttentionRead(input)).toBe(expected);
  });
});

describe('combineAttentionReads', () => {
  it('is pending if any read is pending, even when another failed', () => {
    expect(combineAttentionReads(['ready', 'failed', 'pending'])).toEqual({
      state: 'pending',
      pending: true,
      failed: false,
    });
  });

  it('is failed when none is pending and one failed', () => {
    expect(combineAttentionReads(['ready', 'failed'])).toEqual({
      state: 'failed',
      pending: false,
      failed: true,
    });
  });

  it('is ready when every read is ready, and for no reads', () => {
    expect(combineAttentionReads(['ready', 'ready']).state).toBe('ready');
    expect(combineAttentionReads([]).state).toBe('ready');
  });
});
