/**
 * MYK9-3234: the pager starts from the verified hosted Max rows floor and notices a lowered one.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { logger } from '@myk9/core';
import { createPagerServerLimit, HOSTED_MAX_ROWS_FLOOR } from '../pagerServerLimit';

describe('createPagerServerLimit with the hosted floor', () => {
  const error = vi.spyOn(logger, 'error');
  beforeEach(() => {
    error.mockReset();
    error.mockImplementation(() => undefined);
  });

  it('ends a read on a short first page', () => {
    const limit = createPagerServerLimit(HOSTED_MAX_ROWS_FLOOR);
    expect(limit.pageEndsRead(0, 40, 1000)).toBe(true);
    expect(limit.pageEndsRead(0, 1000, 1000)).toBe(false);
  });

  it('logs once and lowers the floor when a short page was followed by more rows', () => {
    const limit = createPagerServerLimit(HOSTED_MAX_ROWS_FLOOR);

    expect(limit.pageEndsRead(500, 300, 1000)).toBe(true);
    expect(error).toHaveBeenCalledTimes(1);
    // The floor is exactly 500 now, and the same cap logs nothing more.
    expect(limit.pageEndsRead(0, 500, 1000)).toBe(false);
    expect(limit.pageEndsRead(0, 499, 1000)).toBe(true);
    limit.observeFollowedPage(500, 1000);
    expect(error).toHaveBeenCalledTimes(1);
  });

  it('does not log for a full page that was followed by more rows', () => {
    const limit = createPagerServerLimit(HOSTED_MAX_ROWS_FLOOR);
    limit.observeFollowedPage(1000, 1000);
    expect(error).not.toHaveBeenCalled();
  });

  it('returns to the seeded floor on reset', () => {
    const limit = createPagerServerLimit(HOSTED_MAX_ROWS_FLOOR);
    limit.observeFollowedPage(500, 1000);
    limit.reset();
    expect(limit.pageEndsRead(0, 700, 1000)).toBe(true);
  });
});
